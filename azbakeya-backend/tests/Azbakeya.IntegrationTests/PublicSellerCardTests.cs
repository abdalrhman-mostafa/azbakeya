using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The public seller card is the only place contact details leave the API without a login, so it
/// publishes them only for an account that has something on sale. These tests walk the three cases:
/// nothing listed, a draft, and a live listing.
/// </summary>
public class PublicSellerCardTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public PublicSellerCardTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"card-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Seller Card Tester",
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

    private static async Task SetContactDetailsAsync(HttpClient client)
    {
        var csrf = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        var request = new HttpRequestMessage(HttpMethod.Patch, "/api/users/me")
        {
            Content = JsonContent.Create(new
            {
                whatsappNumber = "+20 100 123 4567",
                facebookUrl = "https://facebook.com/seller.card.tester"
            })
        };
        request.Headers.Add("X-CSRF-Token", csrf.GetProperty("csrfToken").GetString()!);
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(request)).StatusCode);
    }

    private static async Task<Guid> CreateListingAsync(HttpClient client, string status)
    {
        var csrf = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title = $"كتاب بطاقة البائع {Guid.NewGuid():N}",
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
            })
        };
        request.Headers.Add("X-CSRF-Token", csrf.GetProperty("csrfToken").GetString()!);
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
    }

    private async Task<JsonElement> PublicCardAsync(Guid userId)
    {
        // Anonymous: the card is public, which is exactly why it has to be careful.
        var anonymous = _factory.CreateClient();
        return await anonymous.GetFromJsonAsync<JsonElement>($"/api/users/{userId}/public");
    }

    [Fact]
    public async Task An_Account_With_Nothing_Listed_Publishes_No_Contact_Details()
    {
        var (client, userId) = await SignedInAsync(_factory);
        await SetContactDetailsAsync(client);

        var card = await PublicCardAsync(userId);
        Assert.Equal("Seller Card Tester", card.GetProperty("displayName").GetString());
        Assert.Equal(JsonValueKind.Null, card.GetProperty("whatsappNumber").ValueKind);
        Assert.Equal(JsonValueKind.Null, card.GetProperty("facebookUrl").ValueKind);
    }

    [Fact]
    public async Task A_Draft_Does_Not_Publish_Contact_Details()
    {
        var (client, userId) = await SignedInAsync(_factory);
        await SetContactDetailsAsync(client);
        await CreateListingAsync(client, "DRAFT");

        var card = await PublicCardAsync(userId);
        Assert.Equal(JsonValueKind.Null, card.GetProperty("whatsappNumber").ValueKind);
        Assert.Equal(JsonValueKind.Null, card.GetProperty("facebookUrl").ValueKind);
    }

    [Fact]
    public async Task A_Live_Listing_Publishes_Them_To_A_Buyer()
    {
        var (client, userId) = await SignedInAsync(_factory);
        await SetContactDetailsAsync(client);
        await CreateListingAsync(client, "ACTIVE");

        var card = await PublicCardAsync(userId);
        Assert.Contains("1001234567", card.GetProperty("whatsappNumber").GetString());
        Assert.Contains("seller.card.tester", card.GetProperty("facebookUrl").GetString());
    }
}
