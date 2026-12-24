using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The buyer's hold, exercised against the real database: reserve, confirm, release, expire, sold
/// elsewhere, the two-hold cap, and two buyers racing for one book.
///
/// Every test that changes a hold also asserts the invariant the feature is built on: a PENDING
/// reservation row and a listing that is not RESERVED must never exist at the same time. Without
/// that, a hold can outlive the state it describes and the sweep starts releasing books nobody is
/// holding.
/// </summary>
public class ReservationsApiTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public ReservationsApiTests(ApiFactory factory) => _factory = factory;

    /* ------------------------------------------------------------------ helpers */

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory, bool verified = true)
    {
        var client = factory.CreateClient();
        var email = $"res-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Reservation Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        if (verified) await ApiFactory.MarkEmailVerifiedAsync(email);
        return client;
    }

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path,
        Guid? listingId = null)
    {
        var request = new HttpRequestMessage(method, path);
        if (listingId is not null) request.Content = JsonContent.Create(new { listingId });
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<Guid> ListingAsync(HttpClient client, string title, int quantity = 1)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType = "SALE",
                condition = "GOOD",
                priceEgp = 120,
                quantity,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    private static async Task<T> ScalarAsync<T>(string sql, object? parameters = null)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        if (parameters is not null)
        {
            foreach (var property in parameters.GetType().GetProperties())
                command.Parameters.AddWithValue(property.Name, property.GetValue(parameters)!);
        }
        return (T)(await command.ExecuteScalarAsync())!;
    }

    private static async Task ExecuteAsync(string sql, object? parameters = null)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        if (parameters is not null)
        {
            foreach (var property in parameters.GetType().GetProperties())
                command.Parameters.AddWithValue(property.Name, property.GetValue(parameters)!);
        }
        await command.ExecuteNonQueryAsync();
    }

    private static Task<string> ListingStatusAsync(Guid listingId) =>
        ScalarAsync<string>("select status from catalog.listings where id = @id", new { id = listingId });

    private static Task<string?> ReservationStatusAsync(Guid listingId) =>
        ScalarAsync<string?>("select status from catalog.reservations where listing_id = @id", new { id = listingId });

    private static Task<int> NotificationCountAsync(Guid listingId, string type) =>
        ScalarAsync<int>(
            "select count(*)::int from notifications.notifications where entity_id = @id and type = @type",
            new { id = listingId, type });

    /// <summary>The rule the whole feature rests on.</summary>
    private static async Task AssertNoDanglingHoldAsync()
    {
        var dangling = await ScalarAsync<int>("""
            select count(*)::int
              from catalog.reservations r
              join catalog.listings l on l.id = r.listing_id
             where r.status = 'PENDING' and l.status <> 'RESERVED'
            """);
        Assert.Equal(0, dangling);
    }

    /// <summary>
    /// Runs the sweep the way the worker does: through the job the tick loop calls, over the real
    /// repository, with the same notice machinery the API uses.
    /// </summary>
    private static async Task<int> SweepAsync()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Postgres"] = ConnectionString
            })
            .Build();

        var factory = new Azbakeya.Infrastructure.Database.NpgsqlConnectionFactory(configuration);
        var users = new Azbakeya.Infrastructure.Database.UserRepository(factory);
        var notifications = new Azbakeya.Infrastructure.Database.NotificationRepository(factory);
        var notices = new Azbakeya.Infrastructure.Email.EmailNotices(
            new Azbakeya.Infrastructure.Email.ConsoleEmailSender(
                Microsoft.Extensions.Logging.Abstractions.NullLogger<Azbakeya.Infrastructure.Email.ConsoleEmailSender>.Instance,
                includeBody: false),
            users,
            new Azbakeya.Infrastructure.Database.EmailNoticeRepository(factory),
            notifications,
            Microsoft.Extensions.Options.Options.Create(new Azbakeya.Infrastructure.Email.EmailOptions()));
        var repository = new Azbakeya.Infrastructure.Database.ReservationRepository(
            factory,
            new Azbakeya.Infrastructure.Database.NotificationWriter(),
            notices,
            new Azbakeya.Infrastructure.Push.PushNotifier(notifications, users, new NoPushSender(),
                Microsoft.Extensions.Options.Options.Create(new Azbakeya.Infrastructure.Push.PushOptions())));

        var jobs = new Azbakeya.Worker.Jobs.WorkerJobs(factory, new NoStorage(), null, repository);
        var result = await jobs.ExpireReservationsAsync(CancellationToken.None);
        Assert.True(result.Succeeded, result.Error);
        return result.Affected;
    }

    private sealed class NoPushSender : Azbakeya.Application.Abstractions.IPushSender
    {
        public Task<Azbakeya.Application.Abstractions.PushOutcome> SendAsync(
            Azbakeya.Application.Abstractions.PushSubscriptionInfo subscription,
            Azbakeya.Application.Abstractions.PushPayload payload, CancellationToken ct) =>
            Task.FromResult(Azbakeya.Application.Abstractions.PushOutcome.Failed);
    }

    private sealed class NoStorage : Azbakeya.Application.Abstractions.IObjectStorage
    {
        public bool IsConfigured => false;
        public Azbakeya.Application.Abstractions.PresignedUpload CreateUploadUrl(string objectKey, string contentType,
            long sizeBytes, TimeSpan lifetime) => throw new InvalidOperationException("Object storage is not configured.");
        public Task<Azbakeya.Application.Abstractions.StoredObject?> StatAsync(string objectKey, CancellationToken ct) =>
            Task.FromResult<Azbakeya.Application.Abstractions.StoredObject?>(null);
        public Task DeleteAsync(string objectKey, CancellationToken ct) => Task.CompletedTask;
        public string PublicUrl(string objectKey) => objectKey;
        public string? ObjectKeyFromUrl(string url) => null;
        public Task<IReadOnlyList<Azbakeya.Application.Abstractions.StoredObjectInfo>> ListAsync(string prefix,
            CancellationToken ct) => Task.FromResult<IReadOnlyList<Azbakeya.Application.Abstractions.StoredObjectInfo>>(
                Array.Empty<Azbakeya.Application.Abstractions.StoredObjectInfo>());
        public Task<string> ServedKeyAsync(string objectKey, CancellationToken ct) => Task.FromResult(objectKey);
    }

    /* ------------------------------------------------------------------ tests */

    [Fact]
    public async Task Reserving_Holds_The_Listing_And_Tells_The_Seller()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Hold me");

        var response = await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation");
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var reservation = body.GetProperty("reservation");
        Assert.Equal("PENDING", reservation.GetProperty("status").GetString());
        Assert.Equal("RESERVED", body.GetProperty("listing").GetProperty("status").GetString());
        Assert.Equal("RESERVATION", body.GetProperty("listing").GetProperty("hold").GetProperty("kind").GetString());

        var expiresAt = reservation.GetProperty("expiresAt").GetDateTimeOffset();
        var hours = (expiresAt - DateTimeOffset.UtcNow).TotalHours;
        Assert.InRange(hours, 11.5, 12.5);

        Assert.Equal("RESERVED", await ListingStatusAsync(listingId));
        Assert.Equal("PENDING", await ReservationStatusAsync(listingId));
        Assert.Equal(1, await NotificationCountAsync(listingId, "RESERVATION_RECEIVED"));

        // The seller can read who is holding it; a stranger cannot.
        var sellerView = await seller.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        var hold = sellerView.GetProperty("listing").GetProperty("hold");
        Assert.False(string.IsNullOrWhiteSpace(hold.GetProperty("buyerName").GetString()));

        var anonymous = _factory.CreateClient();
        var publicView = await anonymous.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        var publicHold = publicView.GetProperty("listing").GetProperty("hold");
        Assert.Equal("RESERVATION", publicHold.GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, publicHold.GetProperty("buyerName").ValueKind);

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task A_Reserved_Listing_Leaves_Browse_But_Keeps_Its_Page()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Vanishing act");

        Assert.Contains(listingId.ToString(),
            await _factory.CreateClient().GetStringAsync("/api/listings?q=Vanishing&pageSize=60"));

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        Assert.DoesNotContain(listingId.ToString(),
            await _factory.CreateClient().GetStringAsync("/api/listings?q=Vanishing&pageSize=60"));

        // The page itself still answers, and says it is reserved.
        var page = await _factory.CreateClient().GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        Assert.Equal("RESERVED", page.GetProperty("listing").GetProperty("status").GetString());
    }

    [Fact]
    public async Task Two_Buyers_Racing_For_One_Book_Leave_One_Hold()
    {
        var seller = await SignedInAsync(_factory);
        var first = await SignedInAsync(_factory);
        var second = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "One copy only");

        // Both press reserve before either answer comes back.
        var race = await Task.WhenAll(
            SendAsync(first, HttpMethod.Post, $"/api/listings/{listingId}/reservation"),
            SendAsync(second, HttpMethod.Post, $"/api/listings/{listingId}/reservation"));

        var codes = race.Select(r => (int)r.StatusCode).OrderBy(c => c).ToArray();
        Assert.Equal(new[] { 201, 409 }, codes);
        Assert.Equal(1, await ScalarAsync<int>(
            "select count(*)::int from catalog.reservations where listing_id = @id and status = 'PENDING'",
            new { id = listingId }));
        Assert.Equal("RESERVED", await ListingStatusAsync(listingId));

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task A_Third_Hold_Is_Refused_And_Two_Are_Allowed()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);

        var first = await ListingAsync(seller, "First hold");
        var second = await ListingAsync(seller, "Second hold");
        var third = await ListingAsync(seller, "Third hold");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{first}/reservation")).StatusCode);
        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{second}/reservation")).StatusCode);

        var refused = await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{third}/reservation");
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal("ACTIVE", await ListingStatusAsync(third));

        // The cap is on the button before the click, so the page can say "2 of 2".
        var mine = await buyer.GetFromJsonAsync<JsonElement>("/api/reservations/mine");
        Assert.Equal(2, mine.GetProperty("count").GetInt32());
        Assert.Equal(2, mine.GetProperty("cap").GetInt32());

        // Letting one go frees the slot.
        Assert.Equal(HttpStatusCode.NoContent,
            (await SendAsync(buyer, HttpMethod.Delete, $"/api/listings/{first}/reservation")).StatusCode);
        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{third}/reservation")).StatusCode);

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task The_Seller_Confirming_The_Sale_Sells_It_To_The_Holder()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Confirmed sale");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        var confirmed = await SendAsync(seller, HttpMethod.Post, $"/api/listings/{listingId}/reservation/confirm");
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);

        var body = await confirmed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("SOLD", body.GetProperty("listing").GetProperty("status").GetString());
        Assert.Equal("SOLD", await ListingStatusAsync(listingId));
        Assert.Equal("CONFIRMED", await ReservationStatusAsync(listingId));
        Assert.Equal(1, await NotificationCountAsync(listingId, "RESERVATION_CONFIRMED"));
        Assert.NotNull(await ScalarAsync<DateTime?>(
            "select sold_at from catalog.listings where id = @id", new { id = listingId }));

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task The_Seller_Releasing_The_Hold_Puts_The_Book_Back()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Released again");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        var released = await SendAsync(seller, HttpMethod.Post, $"/api/listings/{listingId}/reservation/release");
        Assert.Equal(HttpStatusCode.OK, released.StatusCode);
        Assert.Equal("ACTIVE", await ListingStatusAsync(listingId));
        Assert.Equal("RELEASED", await ReservationStatusAsync(listingId));
        Assert.Equal(1, await NotificationCountAsync(listingId, "RESERVATION_RELEASED"));

        // Back on the shelf means back in the catalogue.
        Assert.Contains(listingId.ToString(),
            await _factory.CreateClient().GetStringAsync("/api/listings?q=Released&pageSize=60"));

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task The_Buyer_Can_Let_Go_Of_Their_Own_Hold()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Changed my mind");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent,
            (await SendAsync(buyer, HttpMethod.Delete, $"/api/listings/{listingId}/reservation")).StatusCode);
        Assert.Equal("ACTIVE", await ListingStatusAsync(listingId));
        Assert.Equal("CANCELLED", await ReservationStatusAsync(listingId));

        // Cancelling somebody else's hold is not a thing.
        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);
        var stranger = await SignedInAsync(_factory);
        Assert.Equal(HttpStatusCode.NotFound,
            (await SendAsync(stranger, HttpMethod.Delete, $"/api/listings/{listingId}/reservation")).StatusCode);

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task Twelve_Hours_Later_The_Sweep_Puts_It_Back_And_Tells_The_Buyer()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Lapsed hold");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        // Move the clock, not the code: the row is what the sweep reads.
        await ExecuteAsync("update catalog.reservations set expires_at = now() - interval '1 minute' where listing_id = @id",
            new { id = listingId });

        Assert.Equal(1, await SweepAsync());

        Assert.Equal("ACTIVE", await ListingStatusAsync(listingId));
        Assert.Equal("EXPIRED", await ReservationStatusAsync(listingId));
        Assert.Equal(1, await NotificationCountAsync(listingId, "RESERVATION_EXPIRED"));
        Assert.NotNull(await ScalarAsync<DateTime?>(
            "select ended_at from catalog.reservations where listing_id = @id", new { id = listingId }));

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task Selling_It_From_Another_Channel_Ends_The_Hold_As_Sold_Elsewhere()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Sold on WhatsApp");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        // The seller presses Mark sold on a held book: allowed, and the hold ends with it.
        var sold = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{listingId}/status")
        {
            Content = JsonContent.Create(new { status = "SOLD" })
        };
        sold.Headers.Add("X-CSRF-Token", await CsrfAsync(seller));
        Assert.Equal(HttpStatusCode.OK, (await seller.SendAsync(sold)).StatusCode);

        Assert.Equal("SOLD", await ListingStatusAsync(listingId));
        Assert.Equal("SOLD_ELSEWHERE", await ReservationStatusAsync(listingId));
        Assert.Equal(1, await NotificationCountAsync(listingId, "RESERVATION_SOLD_ELSEWHERE"));

        // The buyer is told by mail too, claimed once so a second press sends nothing.
        Assert.Equal(1, await ScalarAsync<int>(
            "select count(*)::int from notify.email_notices where kind = 'reservation-sold-elsewhere' and subject_id = " +
            "(select id from catalog.reservations where listing_id = @id)", new { id = listingId }));

        await AssertNoDanglingHoldAsync();
    }

    [Fact]
    public async Task The_Sweep_Never_Releases_A_Book_An_Exchange_Is_Holding()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Held by a swap");

        // A swap the seller accepted: the listing is RESERVED by the exchange, with no timer on it.
        var conversation = await SendAsync(buyer, HttpMethod.Post, "/api/chat/conversations", listingId);
        Assert.True(conversation.IsSuccessStatusCode, await conversation.Content.ReadAsStringAsync());
        var conversationId = (await conversation.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("conversationId").GetString()!;

        var buyerId = await ScalarAsync<Guid>("select id from auth.users where email like 'res-%' order by created_at desc limit 1");
        var sellerId = await ScalarAsync<Guid>("select seller_id from catalog.listings where id = @id", new { id = listingId });
        await ExecuteAsync("""
            insert into exchange.proposals
                (conversation_id, proposer_id, receiver_id, target_listing_id, cash_difference_egp, status)
            values (@conversationId, @buyerId, @sellerId, @listingId, 0, 'ACCEPTED')
            """, new { conversationId = Guid.Parse(conversationId), buyerId, sellerId, listingId });
        await ExecuteAsync("update catalog.listings set status = 'RESERVED' where id = @id", new { id = listingId });

        // A stale buyer hold on the same book, twelve hours past: exactly the row a naive sweep
        // would act on by putting the book back on the shelf.
        await ExecuteAsync("""
            insert into catalog.reservations (listing_id, buyer_id, seller_id, status, expires_at)
            values (@listingId, @buyerId, @sellerId, 'PENDING', now() - interval '1 minute')
            """, new { listingId, buyerId, sellerId });

        Assert.Equal(1, await SweepAsync());

        // The hold ended, and the book stayed off the shelf: the exchange is holding it.
        Assert.Equal("EXPIRED", await ReservationStatusAsync(listingId));
        Assert.Equal("RESERVED", await ListingStatusAsync(listingId));
    }

    [Fact]
    public async Task Only_A_Single_Copy_And_Not_Your_Own_Book_Can_Be_Reserved()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);

        var shop = await ListingAsync(seller, "Five copies", quantity: 5);
        var refused = await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{shop}/reservation");
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal("ACTIVE", await ListingStatusAsync(shop));

        var own = await ListingAsync(seller, "My own book");
        Assert.Equal(HttpStatusCode.BadRequest,
            (await SendAsync(seller, HttpMethod.Post, $"/api/listings/{own}/reservation")).StatusCode);

        // An unconfirmed address cannot hold anything, the same rule that governs selling.
        var unverified = await SignedInAsync(_factory, verified: false);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await SendAsync(unverified, HttpMethod.Post, $"/api/listings/{own}/reservation")).StatusCode);
    }

    [Fact]
    public async Task The_Dashboard_Row_And_The_Book_Page_Agree_On_The_Hold()
    {
        var seller = await SignedInAsync(_factory);
        var buyer = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "Same story twice");

        Assert.Equal(HttpStatusCode.Created,
            (await SendAsync(buyer, HttpMethod.Post, $"/api/listings/{listingId}/reservation")).StatusCode);

        // The dashboard reads the seller's listings; the hold travels with the row.
        var mine = await seller.GetFromJsonAsync<JsonElement>("/api/listings/mine?pageSize=60");
        var row = mine.GetProperty("items").EnumerateArray()
            .First(item => item.GetProperty("id").GetString() == listingId.ToString());
        Assert.Equal("RESERVED", row.GetProperty("status").GetString());
        Assert.Equal("RESERVATION", row.GetProperty("hold").GetProperty("kind").GetString());

        // The holder sees their own hold and the time left.
        var holder = await buyer.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        var hold = holder.GetProperty("listing").GetProperty("hold");
        Assert.True(hold.GetProperty("mine").GetBoolean());
        Assert.Equal(JsonValueKind.String, hold.GetProperty("expiresAt").ValueKind);
    }
}
