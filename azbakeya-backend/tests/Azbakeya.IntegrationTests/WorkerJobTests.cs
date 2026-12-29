using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Notify;
using Azbakeya.Infrastructure.Storage;
using Azbakeya.Worker.Jobs;
using Microsoft.Extensions.Configuration;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

// The picture check writes the row /health/report reads, so it and the health test must not overlap:
// a run of one in the middle of the other would answer 503 for a healthy site.
[Collection("serial-content-checks")]
public class WorkerJobTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public WorkerJobTests(ApiFactory factory) => _factory = factory;

    private static IConfiguration Configuration() =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Postgres"] = ConnectionString
            })
            .Build();

    private static WorkerJobs Jobs() =>
        new WorkerJobs(new NpgsqlConnectionFactory(Configuration()), new UnconfiguredStorage());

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

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"wk-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Worker Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        // Posting a listing or opening a conversation needs a confirmed address. This is the
        // state the verification link leaves behind, set directly so no test waits on mail.
        await ApiFactory.MarkEmailVerifiedAsync(email);
        return client;
    }

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<Guid> ListingAsync(HttpClient client, string title, string listingType = "EXCHANGE")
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
                listingType,
                condition = "GOOD",
                priceEgp = listingType == "EXCHANGE" ? (decimal?)null : 100m,
                quantity = 1,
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

    [Fact]
    public async Task Expired_Listings_Are_Marked_Expired_And_Re_Runs_Are_Idempotent()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب منتهي", "SALE");
        await ExecuteAsync("update catalog.listings set expires_at = now() - interval '1 hour' where id = @Id",
            new { Id = listingId });

        var jobs = Jobs();
        var first = await jobs.ExpireListingsAsync(CancellationToken.None);
        var second = await jobs.ExpireListingsAsync(CancellationToken.None);

        Assert.True(first.Affected >= 1);
        Assert.Equal(0, second.Affected);
        Assert.Equal("EXPIRED", await ScalarAsync<string>(
            "select status from catalog.listings where id = @Id", new { Id = listingId }));
    }

    [Fact]
    public async Task Expired_Proposals_Are_Marked_Expired()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف منتهي");
        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "عرض منتهي");

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/exchange/proposals")
        {
            Content = JsonContent.Create(new
            {
                targetListingId = target, offeredListingIds = new[] { offered }, cashDifferenceEgp = 0m
            })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(buyer));
        var created = await buyer.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var proposalId = (await created.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("proposal").GetProperty("id").GetString();

        await ExecuteAsync("update exchange.proposals set expires_at = now() - interval '1 hour' where id = @Id",
            new { Id = Guid.Parse(proposalId!) });

        var result = await Jobs().ExpireProposalsAsync(CancellationToken.None);
        Assert.True(result.Affected >= 1);
        Assert.Equal("EXPIRED", await ScalarAsync<string>(
            "select status from exchange.proposals where id = @Id", new { Id = Guid.Parse(proposalId!) }));
    }

    [Fact]
    public async Task Outbox_Drains_Handled_And_Marks_Unhandled_As_Skipped()
    {
        var jobs = Jobs();

        // This test makes its own events rather than leaning on the table being empty. Every test in
        // this project shares one database, so "the outbox is empty right now" is a fact about the
        // other tests, not a fixture this one can depend on.
        var skippedType = $"push.send.{Guid.NewGuid():N}";
        await ExecuteAsync("""
            insert into core.outbox_events (event_type, aggregate_type, payload)
            values (@skippedType, 'notification', '{}'::jsonb)
            """, new { skippedType });

        await ExecuteAsync("""
            insert into core.outbox_events (event_type, aggregate_type, payload)
            values ('listing.expired', 'listing', '{}'::jsonb)
            """);

        var first = await jobs.ProcessOutboxAsync(CancellationToken.None);
        Assert.True(first.Affected >= 1);
        Assert.True(first.Skipped >= 1);
        Assert.Contains("skipped", first.Note);

        // Unimplemented push/email events must be marked SKIPPED with processed_at left NULL.
        var skippedRow = await ScalarAsync<long>(
            "select count(*) from core.outbox_events where event_type = @skippedType and status = 'SKIPPED' and processed_at is null and skipped_at is not null",
            new { skippedType });
        Assert.Equal(1L, skippedRow);

        // Handled events must be marked PROCESSED with processed_at set.
        var processedRow = await ScalarAsync<long>(
            "select count(*) from core.outbox_events where event_type = 'listing.expired' and status = 'PROCESSED' and processed_at is not null");
        Assert.True(processedRow >= 1L);

        // Idempotence: a second pass does not re-pick SKIPPED or PROCESSED rows.
        var pending = await PendingIdsAsync();
        await jobs.ProcessOutboxAsync(CancellationToken.None);
        foreach (var id in pending)
        {
            var still = await ScalarAsync<long>(
                "select count(*) from core.outbox_events where id = @id and status = 'PENDING'",
                new { id });
            Assert.Equal(0L, still);
        }
    }

    private static async Task<IReadOnlyList<Guid>> PendingIdsAsync()
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "select id from core.outbox_events where status = 'PENDING' limit 100", connection);
        var ids = new List<Guid>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync()) ids.Add(reader.GetGuid(0));
        return ids;
    }

    [Fact]
    public async Task Housekeeping_And_Partitions_Run_Cleanly()
    {
        var jobs = Jobs();
        var partitions = await jobs.EnsureAdPartitionsAsync(CancellationToken.None);
        var housekeeping = await jobs.HousekeepingAsync(CancellationToken.None);
        var rollup = await jobs.RollupAdStatsAsync(CancellationToken.None);

        Assert.Equal(3, partitions.Affected);
        Assert.NotNull(housekeeping.Note);
        Assert.True(rollup.Affected >= 0);
    }

    [Fact]
    public async Task Upload_Cleanup_Skips_Work_When_Storage_Is_Not_Configured()
    {
        var result = await Jobs().CleanupOrphanedUploadsAsync(CancellationToken.None);
        Assert.Equal(0, result.Affected);
        Assert.Contains("not configured", result.Note);
    }

    [Fact]
    public async Task Upload_Cleanup_Keeps_The_Original_Of_A_Photo_A_Row_Still_Names()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب بصورة محفوظة", "SALE");

        // A photo is two objects under one stem, and the row names the copy the site serves. The
        // original beside it is named by nothing, which is how every cover older than a day used to
        // be deleted: the original was swept, and a delete takes the whole stem with it.
        var stem = $"listings/{listingId:N}/{Guid.NewGuid():N}";
        var copy = $"{stem}.webp";
        var original = $"{stem}.jpg";
        await ExecuteAsync(
            "insert into catalog.listing_photos (listing_id, image_url, sort_order) values (@Id, @Url, 90)",
            new { Id = listingId, Url = $"/api/uploads/{copy}" });

        // An upload nobody confirmed: the case the sweep exists for.
        var abandoned = $"listings/{listingId:N}/{Guid.NewGuid():N}.jpg";
        var storage = new MemoryStorage(original, copy, abandoned);
        var jobs = new WorkerJobs(new NpgsqlConnectionFactory(Configuration()), storage);

        var result = await jobs.CleanupOrphanedUploadsAsync(CancellationToken.None);

        Assert.Equal(1, result.Affected);
        Assert.True(storage.Holds(original));
        Assert.True(storage.Holds(copy));
        Assert.False(storage.Holds(abandoned));

        // The listing and its photo row go with the test. A row left naming a picture the site
        // cannot serve is what turns the picture check red on a machine that is perfectly fine.
        await ExecuteAsync("delete from catalog.listings where id = @Id", new { Id = listingId });
    }

    [Fact]
    public async Task Photo_Check_Records_What_The_Site_Answered()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب بصورة ناقصة", "SALE");

        // A row naming a picture the site cannot serve: the failure of 2026-12-27, when the objects
        // went and the rows stayed and nothing said so.
        var url = $"/api/uploads/listings/{listingId:N}/{Guid.NewGuid():N}.webp";
        await ExecuteAsync(
            "insert into catalog.listing_photos (listing_id, image_url, sort_order) values (@Id, @Url, 91)",
            new { Id = listingId, Url = url });

        // The test host answers every /api/uploads route with 404: it has no object storage.
        var site = _factory.CreateClient().BaseAddress!.ToString().TrimEnd('/');
        var result = await Jobs().CheckListingPhotosAsync(CancellationToken.None, TimeSpan.Zero, site);

        Assert.True(result.Affected >= 1);
        Assert.Contains(url, result.Note);
        // A failure says which listing it is about: "a picture is missing" sends nobody anywhere.
        Assert.Contains(listingId.ToString(), result.Note);

        var failing = await ScalarAsync<int>("select failing from core.content_checks where name = 'listing-photos'");
        Assert.True(failing >= 1);

        // Put the table back as it was: a row left saying "something fails" would turn the health
        // answer of every test after this one red, which is exactly the mistake this test guards.
        // The listing goes too, and its photo rows with it: a listing left behind keeps a picture
        // row that answers 404, which is the same red report by another route.
        await ExecuteAsync("delete from catalog.listings where id = @Id", new { Id = listingId });
        await ExecuteAsync("delete from core.content_checks where name = 'listing-photos'");
    }

    [Fact]
    public async Task Viewing_A_Listing_Counts_One_Row_Per_Day()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب مشاهد", "SALE");
        var before = await ScalarAsync<long>(
            "select coalesce(sum(views),0) from catalog.listing_daily_views where listing_id = @Id",
            new { Id = listingId });

        await seller.GetAsync($"/api/listings/{listingId}");
        await seller.GetAsync($"/api/listings/{listingId}");

        var after = await ScalarAsync<long>(
            "select coalesce(sum(views),0) from catalog.listing_daily_views where listing_id = @Id",
            new { Id = listingId });

        // The same reader twice is one view: a refresh is not a second reader.
        Assert.Equal(before + 1, after);
    }

    [Fact]
    public async Task Contact_Click_Is_Recorded_For_Logged_In_Viewers_Only()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب تواصل", "SALE");
        var viewer = await SignedInAsync(_factory);

        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{listingId}/contact-click")
        {
            Content = JsonContent.Create(new { channel = "WHATSAPP" })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(viewer));
        Assert.Equal(HttpStatusCode.NoContent, (await viewer.SendAsync(request)).StatusCode);

        Assert.Equal(1L, await ScalarAsync<long>(
            "select count(*) from chat.external_contact_clicks where listing_id = @Id", new { Id = listingId }));

        var anonymous = _factory.CreateClient();
        var blocked = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{listingId}/contact-click")
        {
            Content = JsonContent.Create(new { channel = "WHATSAPP" })
        };
        blocked.Headers.Add("X-CSRF-Token", await CsrfAsync(anonymous));
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.SendAsync(blocked)).StatusCode);
    }

    /* ------------------------------------------------- the shop's followers, end to end */

    private static async Task<(HttpClient Client, Guid Id)> RegisterAsync(ApiFactory factory, string accountType)
    {
        var client = factory.CreateClient();
        var email = $"wk-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Worker Tester",
            email,
            password = "Passw0rd1",
            accountType,
            storeName = accountType == "BOOKSTORE" ? "مكتبة الإشعار" : null,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<(HttpClient Client, Guid Id)> ShopAsync(ApiFactory factory)
    {
        var (client, id) = await RegisterAsync(factory, "BOOKSTORE");
        var request = new HttpRequestMessage(HttpMethod.Put, "/api/bookstores/me")
        {
            Content = JsonContent.Create(new { storeName = "مكتبة الإشعار" })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var saved = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        return (client, id);
    }

    private static Task<(HttpClient Client, Guid Id)> ReaderAsync(ApiFactory factory) =>
        RegisterAsync(factory, "INDIVIDUAL");

    private static async Task FollowAsync(HttpClient client, Guid storeId)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, $"/api/bookstores/{storeId}/follow");
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var response = await client.SendAsync(request);
        Assert.True(response.IsSuccessStatusCode, $"follow answered {(int)response.StatusCode}");
    }

    /// <summary>
    /// The worker as production wires it: the follower notices, on the same jobs the daemon runs.
    /// The push is recorded instead of sent, so the test can see the list the notice went to.
    /// </summary>
    private static WorkerJobs JobsWithFollowers(IPushNotifier push)
    {
        var config = Configuration();
        var factory = new NpgsqlConnectionFactory(config);
        var followers = new FollowerNotices(new BookstoreRepository(factory, config), factory,
            new NotificationWriter(), push);
        return new WorkerJobs(factory, new UnconfiguredStorage(), followers: followers);
    }

    private sealed class RecordingPushNotifier : IPushNotifier
    {
        public List<PushNotice> Notices { get; } = new();

        public Task NotifyAsync(PushNotice notice, CancellationToken ct)
        {
            Notices.Add(notice);
            return Task.CompletedTask;
        }
    }

    /// <summary>
    /// The whole chain for a shop's new book: publishing writes the event, the worker delivers it,
    /// and only the readers who follow the shop with the new-book switch on hear about it. Both
    /// halves are checked together because each alone can pass while the pair does nothing: an
    /// event can be written and never claimed, and a notice can fan out to the wrong list.
    /// </summary>
    [Fact]
    public async Task Publishing_A_Book_Reaches_The_Shops_Followers_And_Only_Those_Who_Left_The_Switch_On()
    {
        var (shop, shopId) = await ShopAsync(_factory);
        var (reader, readerId) = await ReaderAsync(_factory);
        var (quiet, quietId) = await ReaderAsync(_factory);
        var (stranger, strangerId) = await ReaderAsync(_factory);

        await FollowAsync(reader, shopId);
        await FollowAsync(quiet, shopId);
        // The quiet reader follows the shop and has turned the new-book switch off. The stranger
        // never followed it. Neither should hear anything.
        await ExecuteAsync("""
            insert into notifications.preferences (user_id, new_listing_enabled)
            values (@quietId, false)
            on conflict (user_id) do update set new_listing_enabled = false
            """, new { quietId });

        var listingId = await ListingAsync(shop, "كتاب للمتابعين", "SALE");

        var pushes = new RecordingPushNotifier();
        var jobs = JobsWithFollowers(pushes);
        await jobs.ProcessOutboxAsync(CancellationToken.None);

        var told = await ScalarAsync<long>("""
            select count(*) from notifications.notifications
             where recipient_id = @readerId and type = 'NEW_LISTING' and entity_id = @listingId
            """, new { readerId, listingId });
        Assert.Equal(1L, told);

        var quietRows = await ScalarAsync<long>("""
            select count(*) from notifications.notifications
             where recipient_id = @quietId and type = 'NEW_LISTING'
            """, new { quietId });
        Assert.Equal(0L, quietRows);

        var strangerRows = await ScalarAsync<long>("""
            select count(*) from notifications.notifications
             where recipient_id = @strangerId and type = 'NEW_LISTING'
            """, new { strangerId });
        Assert.Equal(0L, strangerRows);

        // The push goes to the same list the row did, and it opens the book it is about.
        Assert.Contains(pushes.Notices, n => n.RecipientId == readerId && n.Path == $"/books/{listingId}");
        Assert.DoesNotContain(pushes.Notices, n => n.RecipientId == quietId);
        Assert.DoesNotContain(pushes.Notices, n => n.RecipientId == strangerId);

        // The event is claimed by the delivery, not left pending for the next pass to repeat.
        var status = await ScalarAsync<string>("""
            select status from core.outbox_events
             where event_type = 'listing.published' and aggregate_id = @listingId
            """, new { listingId });
        Assert.Equal("PROCESSED", status);

        // A redelivery refreshes the row the reader already has instead of stacking a second one.
        await ExecuteAsync("""
            insert into core.outbox_events (event_type, aggregate_type, aggregate_id, payload)
            values ('listing.published', 'listing', @listingId, @payload::jsonb)
            """, new
        {
            listingId,
            payload = JsonSerializer.Serialize(new { sellerId = shopId, listingId, title = "كتاب للمتابعين" })
        });
        await jobs.ProcessOutboxAsync(CancellationToken.None);

        var still = await ScalarAsync<long>("""
            select count(*) from notifications.notifications
             where recipient_id = @readerId and type = 'NEW_LISTING' and entity_id = @listingId
            """, new { readerId, listingId });
        Assert.Equal(1L, still);
    }

    private sealed class UnconfiguredStorage : IObjectStorage
    {
        public bool IsConfigured => false;
        public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime) =>
            throw new InvalidOperationException("Object storage is not configured.");
        public Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct) => Task.FromResult<StoredObject?>(null);
        public Task DeleteAsync(string objectKey, CancellationToken ct) => Task.CompletedTask;
        public Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<StoredObjectInfo>>(Array.Empty<StoredObjectInfo>());
        public string PublicUrl(string objectKey) => objectKey;
        public Task<string> ServedKeyAsync(string objectKey, CancellationToken ct) => Task.FromResult(objectKey);
        public string? ObjectKeyFromUrl(string url) => null;
    }

    /// <summary>
    /// A bucket in memory that deletes the way the real one does: the key, and every object under the
    /// same stem. That second half is the point of the test above.
    /// </summary>
    private sealed class MemoryStorage : IObjectStorage
    {
        private readonly Dictionary<string, DateTimeOffset> _objects = new(StringComparer.Ordinal);

        public MemoryStorage(params string[] keys)
        {
            foreach (var key in keys) _objects[key] = DateTimeOffset.UtcNow.AddDays(-3);
        }

        public bool Holds(string key) => _objects.ContainsKey(key);

        public bool IsConfigured => true;

        public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime) =>
            new($"/api/uploads/{objectKey}", objectKey, DateTimeOffset.UtcNow.AddMinutes(15));

        public Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct) =>
            Task.FromResult(_objects.ContainsKey(objectKey) ? new StoredObject(1, "image/webp") : null);

        public Task DeleteAsync(string objectKey, CancellationToken ct)
        {
            var stem = OrphanSweep.StemOf(objectKey);
            foreach (var key in _objects.Keys.Where(k => OrphanSweep.StemOf(k) == stem).ToList())
                _objects.Remove(key);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<StoredObjectInfo>>(_objects
                .Where(pair => pair.Key.StartsWith(prefix, StringComparison.Ordinal))
                .Select(pair => new StoredObjectInfo(pair.Key, 1, pair.Value))
                .ToList());

        public string PublicUrl(string objectKey) => $"/api/uploads/{objectKey}";

        public Task<string> ServedKeyAsync(string objectKey, CancellationToken ct) => Task.FromResult(objectKey);

        public string? ObjectKeyFromUrl(string url) =>
            url.StartsWith("/api/uploads/", StringComparison.Ordinal) ? url["/api/uploads/".Length..] : null;
    }
}
