using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The smaller holes the review found once the big ones were closed: a listing link that opened an
/// unpublished listing, a device token that could be re-pointed at another account, and an ad-event
/// endpoint that took writes from anyone.
/// </summary>
public class VisibilityAndTokenApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public VisibilityAndTokenApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"vis-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Visibility Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        // Posting a listing or opening a conversation needs a confirmed address. This is the
        // state the verification link leaves behind, set directly so no test waits on mail.
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path, object? body)
    {
        var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<Guid> CreateListingAsync(HttpClient client, string status)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var response = await SendAsync(client, HttpMethod.Post, "/api/listings", new
        {
            title = $"كتاب الرؤية {Guid.NewGuid():N}",
            authorText = "نجيب محفوظ",
            language = "ar",
            genreId = 1,
            governorateId,
            districtId,
            listingType = "SALE",
            condition = "GOOD",
            description = "نسخة جيدة",
            priceEgp = 120m,
            quantity = 2,
            sourceMethod = "PHOTO_MANUAL",
            status
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
    }

    [Fact]
    public async Task A_Draft_Listing_Is_Not_Opened_By_Its_Link()
    {
        var (seller, _) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(seller, "DRAFT");

        // The seller still sees it, which is how the edit page works.
        Assert.Equal(HttpStatusCode.OK, (await seller.GetAsync($"/api/listings/{id}")).StatusCode);

        // Anyone else, signed in or not, gets the same answer as for a listing that does not exist.
        var stranger = (await SignedInAsync(_factory)).Client;
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/listings/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await _factory.CreateClient().GetAsync($"/api/listings/{id}")).StatusCode);
    }

    [Fact]
    public async Task A_Device_Token_Cannot_Be_Re_Pointed_At_Another_Account()
    {
        var (first, _) = await SignedInAsync(_factory);
        var (second, _) = await SignedInAsync(_factory);
        var token = $"device-token-{Guid.NewGuid():N}";

        var registered = await SendAsync(first, HttpMethod.Post, "/api/notifications/push-tokens",
            new { platform = "WEB", deviceToken = token });
        Assert.Equal(HttpStatusCode.OK, registered.StatusCode);

        // The same device re-registering for its own account is still fine.
        var again = await SendAsync(first, HttpMethod.Post, "/api/notifications/push-tokens",
            new { platform = "WEB", deviceToken = token });
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);

        // Claiming it for another account is not.
        var stolen = await SendAsync(second, HttpMethod.Post, "/api/notifications/push-tokens",
            new { platform = "WEB", deviceToken = token });
        Assert.Equal(HttpStatusCode.Conflict, stolen.StatusCode);
    }

    [Fact]
    public async Task Ad_Events_Need_A_Signed_In_Viewer()
    {
        var anonymous = _factory.CreateClient();
        var response = await SendAsync(anonymous, HttpMethod.Post, "/api/ads/events",
            new { campaignId = Guid.NewGuid(), eventType = "IMPRESSION" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
