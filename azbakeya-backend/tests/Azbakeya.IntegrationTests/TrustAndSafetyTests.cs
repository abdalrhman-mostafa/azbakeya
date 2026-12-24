using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

public class TrustAndSafetyTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public TrustAndSafetyTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> RegisterAsync(ApiFactory factory, string accountType)
    {
        var client = factory.CreateClient();
        var email = $"ts-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Trust Tester",
            email,
            password = "Passw0rd1",
            accountType,
            storeName = accountType == "BOOKSTORE" ? "مكتبة الاختبار" : null,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        // Posting a listing or opening a conversation needs a confirmed address. This is the
        // state the verification link leaves behind, set directly so no test waits on mail.
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<HttpClient> AdminAsync(ApiFactory factory)
    {
        var (client, userId) = await RegisterAsync(factory, "INDIVIDUAL");
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand("update auth.users set account_type = 'ADMIN' where id = @id", connection);
        command.Parameters.AddWithValue("id", userId);
        await command.ExecuteNonQueryAsync();
        return client;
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

    private static async Task<Guid> ListingAsync(HttpClient client, string title = "كتاب للاختبار")
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var response = await SendAsync(client, HttpMethod.Post, "/api/listings", new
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
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    [Fact]
    public async Task Bookstore_Profile_And_Branches()
    {
        var (store, userId) = await RegisterAsync(_factory, "BOOKSTORE");

        var saved = await SendAsync(store, HttpMethod.Put, "/api/bookstores/me",
            new { storeName = "مكتبة النيل", bio = "كتب جديدة ومستعملة" });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);

        var (_, branchDistrictId) = await TestLocations.FirstAsync(store);
        var branch = await SendAsync(store, HttpMethod.Post, "/api/bookstores/me/branches", new
        {
            label = "الفرع الرئيسي",
            streetAddress = "١٢ شارع طلعت حرب",
            districtId = branchDistrictId,
            workingHours = new { saturday = "10:00-22:00" }
        });
        Assert.Equal(HttpStatusCode.Created, branch.StatusCode);

        var publicProfile = await store.GetFromJsonAsync<JsonElement>($"/api/bookstores/{userId}");
        Assert.Equal("مكتبة النيل", publicProfile.GetProperty("storeName").GetString());
        Assert.False(publicProfile.GetProperty("verified").GetBoolean());
        Assert.Equal(1, publicProfile.GetProperty("branches").GetArrayLength());
    }

    [Fact]
    public async Task A_Store_Lists_Past_The_Old_Ceiling()
    {
        // There is no listing ceiling any more, and this is the test that says so out loud. It used
        // to set the account's own cap to one and assert the second listing was refused; now it
        // sets the same column - the column is still there, unused - and asserts the second and
        // third listings are created anyway, because nothing reads it.
        var (store, userId) = await RegisterAsync(_factory, "BOOKSTORE");
        await SendAsync(store, HttpMethod.Put, "/api/bookstores/me", new { storeName = "مكتبة صغيرة" });

        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand(
                "update auth.bookstore_profiles set listing_cap = 1 where user_id = @id", connection);
            command.Parameters.AddWithValue("id", userId);
            await command.ExecuteNonQueryAsync();
        }

        await ListingAsync(store, "الكتاب الأول");

        var (governorateId, districtId) = await TestLocations.FirstAsync(store);
        for (var i = 2; i <= 3; i++)
        {
            var next = await SendAsync(store, HttpMethod.Post, "/api/listings", new
            {
                title = $"الكتاب رقم {i}",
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
            Assert.Equal(HttpStatusCode.Created, next.StatusCode);
        }
    }

    [Fact]
    public async Task Report_Hide_And_Restore_A_Listing()
    {
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var listingId = await ListingAsync(seller, "نسخة مقرصنة");

        var (reporter, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var report = await SendAsync(reporter, HttpMethod.Post, "/api/moderation/reports",
            new { listingId, reason = "PIRATED_COPY", details = "نسخة مصورة" });
        Assert.Equal(HttpStatusCode.Created, report.StatusCode);

        var duplicate = await SendAsync(reporter, HttpMethod.Post, "/api/moderation/reports",
            new { listingId, reason = "SPAM" });
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);

        var admin = await AdminAsync(_factory);
        var open = await admin.GetFromJsonAsync<JsonElement>("/api/moderation/admin/reports?status=OPEN");
        var reportId = open.GetProperty("items")[0].GetProperty("id").GetString();

        Assert.Equal(HttpStatusCode.OK, (await SendAsync(admin, HttpMethod.Post,
            $"/api/moderation/admin/reports/{reportId}/review", new { valid = true, reason = "Confirmed piracy" })).StatusCode);

        var hidden = await seller.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        Assert.Equal("HIDDEN_UNDER_REVIEW", hidden.GetProperty("listing").GetProperty("status").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(admin, HttpMethod.Post,
            $"/api/moderation/admin/listings/{listingId}/restore", new { reason = "Seller appealed" })).StatusCode);

        var restored = await seller.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}");
        Assert.Equal("ACTIVE", restored.GetProperty("listing").GetProperty("status").GetString());
    }

    [Fact]
    public async Task Non_Admin_Cannot_Use_Moderation_Tools()
    {
        var (user, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        Assert.Equal(HttpStatusCode.Forbidden,
            (await user.GetAsync("/api/moderation/admin/reports")).StatusCode);
    }

    [Fact]
    public async Task Suspended_User_Loses_Access_Immediately()
    {
        var (seller, sellerId) = await RegisterAsync(_factory, "INDIVIDUAL");
        Assert.Equal(HttpStatusCode.OK, (await seller.GetAsync("/api/auth/me")).StatusCode);

        var admin = await AdminAsync(_factory);
        Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(admin, HttpMethod.Post,
            $"/api/moderation/admin/users/{sellerId}/suspend", new { reason = "Spam listings" })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await seller.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Seller_Cannot_Report_Own_Listing()
    {
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var listingId = await ListingAsync(seller);
        var response = await SendAsync(seller, HttpMethod.Post, "/api/moderation/reports",
            new { listingId, reason = "SPAM" });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
