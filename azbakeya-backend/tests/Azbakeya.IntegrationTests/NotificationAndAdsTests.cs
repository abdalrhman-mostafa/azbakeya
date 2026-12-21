using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

public class NotificationAndAdsTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public NotificationAndAdsTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> RegisterAsync(ApiFactory factory, string accountType)
    {
        var client = factory.CreateClient();
        var email = $"nt-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Notify Tester",
            email,
            password = "Passw0rd1",
            accountType,
            storeName = accountType == "BOOKSTORE" ? "مكتبة الإشعارات" : null,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        // Posting a listing or opening a conversation needs a confirmed address. This is the
        // state the verification link leaves behind, set directly so no test waits on mail.
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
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

    private static async Task<Guid> ListingAsync(HttpClient client, string title, string listingType = "EXCHANGE")
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var response = await SendAsync(client, HttpMethod.Post, "/api/listings", new
        {
            title,
            language = "ar",
            genreId = 1,
            governorateId,
            districtId,
            listingType,
            condition = "GOOD",
            priceEgp = listingType == "EXCHANGE" ? (decimal?)null : 150m,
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
    public async Task Exchange_Proposal_Notifies_Receiver_And_Read_State_Tracks()
    {
        var (seller, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var target = await ListingAsync(seller, "كتاب الإشعار");
        var (buyer, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var offered = await ListingAsync(buyer, "كتاب مقابل");

        var proposal = await SendAsync(buyer, HttpMethod.Post, "/api/exchange/proposals",
            new { targetListingId = target, offeredListingIds = new[] { offered }, cashDifferenceEgp = 0m });
        Assert.Equal(HttpStatusCode.Created, proposal.StatusCode);

        var inbox = await seller.GetFromJsonAsync<JsonElement>("/api/notifications?unreadOnly=true");
        Assert.Equal(1, inbox.GetProperty("unread").GetInt32());
        var first = inbox.GetProperty("items")[0];
        Assert.Equal("EXCHANGE_PROPOSAL", first.GetProperty("type").GetString());
        Assert.False(string.IsNullOrWhiteSpace(first.GetProperty("titleAr").GetString()));

        var notificationId = first.GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.NoContent,
            (await SendAsync(seller, HttpMethod.Post, $"/api/notifications/{notificationId}/read")).StatusCode);

        var after = await seller.GetFromJsonAsync<JsonElement>("/api/notifications?unreadOnly=true");
        Assert.Equal(0, after.GetProperty("unread").GetInt32());
    }

    [Fact]
    public async Task Preferences_And_Push_Tokens_Round_Trip()
    {
        var (user, _) = await RegisterAsync(_factory, "INDIVIDUAL");

        var defaults = await user.GetFromJsonAsync<JsonElement>("/api/notifications/preferences");
        Assert.True(defaults.GetProperty("preferences").GetProperty("inAppEnabled").GetBoolean());
        Assert.False(defaults.GetProperty("preferences").GetProperty("whatsappAlertsEnabled").GetBoolean());

        var saved = await SendAsync(user, HttpMethod.Put, "/api/notifications/preferences", new
        {
            inAppEnabled = true, pushEnabled = false, emailEnabled = false, whatsappAlertsEnabled = true
        });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var savedBody = await saved.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(savedBody.GetProperty("preferences").GetProperty("pushEnabled").GetBoolean());

        var token = $"device-{Guid.NewGuid():N}";
        Assert.Equal(HttpStatusCode.OK,
            (await SendAsync(user, HttpMethod.Post, "/api/notifications/push-tokens",
                new { platform = "WEB", deviceToken = token })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await SendAsync(user, HttpMethod.Delete, $"/api/notifications/push-tokens/{token}")).StatusCode);
    }

    [Fact]
    public async Task Plans_Are_Listed_And_Campaigns_Need_Payment_Before_Activation()
    {
        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand("""
                insert into ads.plans (code, name, price_egp, listing_cap, features)
                values ('basic-test', 'Basic test plan', 250, 50, '{"promoted": false}')
                on conflict (code) do update set is_active = true
                """, connection);
            await command.ExecuteNonQueryAsync();
        }

        var (store, _) = await RegisterAsync(_factory, "BOOKSTORE");
        var listing = await ListingAsync(store, "كتاب مروّج", "SALE");

        var plans = await store.GetFromJsonAsync<JsonElement>("/api/plans");
        Assert.Contains(plans.GetProperty("items").EnumerateArray(),
            p => p.GetProperty("code").GetString() == "basic-test");

        var created = await SendAsync(store, HttpMethod.Post, "/api/ads/campaigns", new
        {
            adType = "PROMOTED_LISTING",
            listingId = listing,
            pricingModel = "CPC",
            budgetEgp = 500m,
            startsAt = DateTimeOffset.UtcNow,
            endsAt = DateTimeOffset.UtcNow.AddDays(7)
        });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var campaignId = (await created.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("campaign").GetProperty("id").GetString();

        // Nothing can go live without a paid billing status, and no payment provider is wired up.
        Assert.Equal(HttpStatusCode.Conflict,
            (await SendAsync(store, HttpMethod.Post, $"/api/ads/campaigns/{campaignId}/activate")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await SendAsync(store, HttpMethod.Post, $"/api/ads/campaigns/{campaignId}/pause")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await SendAsync(store, HttpMethod.Post, "/api/ads/events",
                new { campaignId = Guid.Parse(campaignId!), eventType = "IMPRESSION" })).StatusCode);
    }

    [Fact]
    public async Task Individuals_Cannot_Create_Campaigns()
    {
        var (user, _) = await RegisterAsync(_factory, "INDIVIDUAL");
        var response = await SendAsync(user, HttpMethod.Post, "/api/ads/campaigns", new
        {
            adType = "STORE_BANNER",
            bannerImageUrl = "https://example.com/banner.png",
            pricingModel = "CPM",
            budgetEgp = 100m,
            startsAt = DateTimeOffset.UtcNow,
            endsAt = DateTimeOffset.UtcNow.AddDays(3)
        });
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }
}
