using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// An administrator is a superset of a normal account, not a third, lesser thing.
///
/// The defect this holds shut is concrete: the guard on publishing a listing listed the two seller
/// types, INDIVIDUAL and BOOKSTORE, and ADMIN was neither - so the moment an account was promoted to
/// run the moderation console it lost the ability to publish, with a 403 that said only individual
/// and bookstore accounts could create listings. Promotion is a role, and it must not take the
/// marketplace away.
///
/// These tests drive both directions: the administrator can do what a seller does (publish,
/// favourite, report), and the administrator still has what only an administrator has (the
/// moderation console), while an ordinary account still gets 403 there.
/// </summary>
public class AccountRoleTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public AccountRoleTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> RegisterAsync(ApiFactory factory, string accountType)
    {
        var client = factory.CreateClient();
        var email = $"role-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Role Tester",
            email,
            password = "Passw0rd1",
            accountType,
            storeName = accountType == "BOOKSTORE" ? "مكتبة الأدوار" : null,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    /// <summary>
    /// The promotion the moderation console needs, done the way the runbook does it: one row, no new
    /// session. The client the test already holds keeps working, because the session handler rebuilds
    /// the claims from the account row on every request - which is also why an existing administrator
    /// starts being able to publish the moment the new code is running.
    /// </summary>
    private static async Task PromoteToAdminAsync(Guid userId)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "update auth.users set account_type = 'ADMIN' where id = @id", connection);
        command.Parameters.AddWithValue("id", userId);
        Assert.Equal(1, await command.ExecuteNonQueryAsync());
    }

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path, object? body = null)
    {
        var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> PostListingAsync(HttpClient client, string title)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        return await SendAsync(client, HttpMethod.Post, "/api/listings", new
        {
            title,
            language = "ar",
            genreId = 1,
            governorateId,
            districtId,
            listingType = "SALE",
            condition = "GOOD",
            priceEgp = 100m,
            quantity = 1,
            sourceMethod = "PHOTO_MANUAL"
        });
    }

    private static async Task<Guid> CreateListingAsync(HttpClient client, string title = "كتاب للأدوار")
    {
        var response = await PostListingAsync(client, title);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    [Fact]
    public async Task An_Administrator_Can_Publish_A_Listing()
    {
        var (client, userId) = await RegisterAsync(_factory, "INDIVIDUAL");
        await PromoteToAdminAsync(userId);

        // The same client, now an administrator, publishes. This is the request that used to answer
        // 403 "Only individual and bookstore accounts can create listings."
        var response = await PostListingAsync(client, "كتاب ينشره مشرف");
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var listing = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("listing");
        // A listing is born a draft, so creating one proves the permission without publishing it.
        Assert.Equal("DRAFT", listing.GetProperty("status").GetString());
        Assert.Equal(userId, Guid.Parse(listing.GetProperty("sellerId").GetString()!));

        await ListingPublish.PublishAsync(client, Guid.Parse(listing.GetProperty("id").GetString()!));

        // And the storefront is told what it understands: a person selling a book, not a moderator.
        Assert.Equal("INDIVIDUAL", listing.GetProperty("sellerType").GetString());

        // Still an administrator: the promotion was not traded away for the ability to sell.
        var me = await (await client.GetAsync("/api/auth/me")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("ADMIN", me.GetProperty("user").GetProperty("accountType").GetString());
    }

    [Fact]
    public async Task An_Individual_Can_Still_Publish_A_Listing()
    {
        var (client, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var response = await PostListingAsync(client, "كتاب لفرد");
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task A_Bookstore_Still_Sells_As_A_Bookstore()
    {
        var (client, _) = await RegisterAsync(_factory, "BOOKSTORE");
        var response = await PostListingAsync(client, "كتاب من مكتبة");
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var listing = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("listing");
        Assert.Equal("BOOKSTORE", listing.GetProperty("sellerType").GetString());
    }

    [Fact]
    public async Task An_Administrators_Listing_Is_An_Individual_Listing_In_The_Catalogue()
    {
        var (client, userId) = await RegisterAsync(_factory, "INDIVIDUAL");
        await PromoteToAdminAsync(userId);
        var listingId = await CreateListingAsync(client, "كتاب مشرف في الفهرس");

        // The browse filter knows two sellers. An administrator's listing has to be findable as what
        // it is - an individual's - and must not appear as a shop's.
        // Asked for by its own title: the browse page is a window on every listing in the database,
        // and a suite that runs a lot of tests pushes any one row past the first page.
        var asIndividual = await client.GetFromJsonAsync<JsonElement>(
            "/api/listings?sellerType=Individual&pageSize=60&q=%D9%83%D8%AA%D8%A7%D8%A8%20%D9%85%D8%B4%D8%B1%D9%81%20%D9%81%D9%8A%20%D8%A7%D9%84%D9%81%D9%87%D8%B1%D8%B3");
        Assert.Contains(asIndividual.GetProperty("items").EnumerateArray(),
            item => item.GetProperty("id").GetString() == listingId.ToString());

        var asBookstore = await client.GetFromJsonAsync<JsonElement>(
            "/api/listings?sellerType=Bookstore&pageSize=60&q=%D9%83%D8%AA%D8%A7%D8%A8%20%D9%85%D8%B4%D8%B1%D9%81%20%D9%81%D9%8A%20%D8%A7%D9%84%D9%81%D9%87%D8%B1%D8%B3");
        Assert.DoesNotContain(asBookstore.GetProperty("items").EnumerateArray(),
            item => item.GetProperty("id").GetString() == listingId.ToString());
    }

    [Fact]
    public async Task An_Administrator_Keeps_The_Moderation_Console()
    {
        var (admin, adminId) = await RegisterAsync(_factory, "INDIVIDUAL");
        await PromoteToAdminAsync(adminId);
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var listingId = await CreateListingAsync(seller, "كتاب سيُخفى");

        // The console itself.
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/moderation/admin/reports")).StatusCode);

        // An ordinary account still has no way in.
        Assert.Equal(HttpStatusCode.Forbidden, (await seller.GetAsync("/api/moderation/admin/reports")).StatusCode);

        // And a moderation action still works for the administrator.
        var hidden = await SendAsync(admin, HttpMethod.Post, $"/api/moderation/admin/listings/{listingId}/hide",
            new { reason = "Reviewed by a moderator." });
        Assert.Equal(HttpStatusCode.NoContent, hidden.StatusCode);

        var after = await seller.GetFromJsonAsync<JsonElement>($"/api/listings/mine?pageSize=60");
        var row = after.GetProperty("items").EnumerateArray()
            .First(item => item.GetProperty("id").GetString() == listingId.ToString());
        Assert.NotEqual("ACTIVE", row.GetProperty("status").GetString());
    }

    [Fact]
    public async Task An_Administrator_Edit_Keeps_What_The_Field_Was_Before()
    {
        // He asked for an audit a seller could be shown when they dispute an edit: who, when, and
        // what the field was before. The action row already said who and when; details says what.
        var (admin, adminId) = await RegisterAsync(_factory, "INDIVIDUAL");
        await PromoteToAdminAsync(adminId);
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var listingId = await CreateListingAsync(seller, "عنوان قديم");

        var edit = await SendAsync(admin, HttpMethod.Patch, $"/api/moderation/admin/listings/{listingId}",
            new { title = "عنوان جديد", priceEgp = 210 });
        Assert.Equal(HttpStatusCode.OK, edit.StatusCode);

        var after = await seller.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        Assert.Equal("عنوان جديد", after.GetProperty("listing").GetProperty("title").GetString());

        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "select reason, details::text from moderation.actions where listing_id = @id and action_type = 'EDIT_LISTING' order by created_at desc limit 1",
            connection);
        command.Parameters.AddWithValue("id", listingId);
        await using var reader = await command.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync(), "no EDIT_LISTING row was written");

        Assert.Contains("title", reader.GetString(0));
        var details = JsonDocument.Parse(reader.GetString(1)).RootElement;
        Assert.Equal("عنوان قديم", details.GetProperty("title").GetProperty("from").GetString());
        Assert.Equal("عنوان جديد", details.GetProperty("title").GetProperty("to").GetString());
        Assert.Equal(210m, details.GetProperty("priceEgp").GetProperty("to").GetDecimal());
    }

    [Fact]
    public async Task An_Administrator_Can_Clear_A_Title_Now_That_One_Is_Optional()
    {
        var (admin, adminId) = await RegisterAsync(_factory, "INDIVIDUAL");
        await PromoteToAdminAsync(adminId);
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var listingId = await CreateListingAsync(seller, "عنوان هيتمسح");

        var cleared = await SendAsync(admin, HttpMethod.Patch, $"/api/moderation/admin/listings/{listingId}",
            new { title = "" });
        Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);

        var after = await seller.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        Assert.Equal("", after.GetProperty("listing").GetProperty("title").GetString());
    }

    [Fact]
    public async Task An_Administrator_Can_Favourite_And_Report_Like_Anyone()
    {
        var (admin, adminId) = await RegisterAsync(_factory, "INDIVIDUAL");
        await PromoteToAdminAsync(adminId);
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var listingId = await CreateListingAsync(seller, "كتاب للمفضلة والبلاغ");

        var favourite = await SendAsync(admin, HttpMethod.Put, $"/api/favorites/{listingId}");
        Assert.Equal(HttpStatusCode.NoContent, favourite.StatusCode);

        var report = await SendAsync(admin, HttpMethod.Post, "/api/moderation/reports",
            new { listingId, reason = "FAKE_PRICE", details = "Listed at a price that is not real." });
        Assert.Equal(HttpStatusCode.Created, report.StatusCode);

        var favourites = await admin.GetFromJsonAsync<JsonElement>("/api/favorites");
        Assert.Contains(favourites.GetProperty("items").EnumerateArray(),
            item => item.GetProperty("id").GetString() == listingId.ToString());
    }
}
