using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The seller's own numbers: how many people opened each listing and how many asked to reach the
/// seller. Authorised and scoped to the caller, so one seller never sees another seller's counts.
/// </summary>
public class SellerNumbersApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public SellerNumbersApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory, string name)
    {
        var client = factory.CreateClient();
        var email = $"numbers-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = name,
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        return client;
    }

    private static async Task<Guid> PublishedListingAsync(HttpClient client, string title)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                authorText = "Naguib Mahfouz",
                language = "en",
                genreId = 1,
                governorateId,
                districtId,
                listingType = "SALE",
                condition = "GOOD",
                description = "A clean copy.",
                priceEgp = 120m,
                quantity = 1,
                sourceMethod = "PHOTO_MANUAL",
                whatsappNumber = "+201000000123"
            })
        };
        request.Headers.Add("X-CSRF-Token", await Csrf.TokenAsync(client));
        var created = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        var body = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = body.GetProperty("listing").GetProperty("id").GetGuid();
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    private static async Task<JsonElement> NumbersAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/listings/mine/numbers");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task Numbers_Need_A_Signed_In_Caller()
    {
        var response = await _factory.CreateClient().GetAsync("/api/listings/mine/numbers");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task A_Listing_Counts_One_Reader_And_One_Contact()
    {
        var seller = await SignedInAsync(_factory, "Numbers Seller");
        var buyer = await SignedInAsync(_factory, "Numbers Buyer");
        var id = await PublishedListingAsync(seller, "Palace Walk");

        // The seller starts at zero rather than at whatever the row happens to hold.
        var before = await NumbersAsync(seller);
        Assert.Equal(0, before.GetProperty("views").GetInt32());
        Assert.Equal(0, before.GetProperty("contacts").GetInt32());

        // The same reader opening the page twice is one reader.
        await buyer.GetAsync($"/api/listings/{id}");
        await buyer.GetAsync($"/api/listings/{id}");

        var click = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{id}/contact-click")
        {
            Content = JsonContent.Create(new { channel = "WHATSAPP" })
        };
        click.Headers.Add("X-CSRF-Token", await Csrf.TokenAsync(buyer));
        Assert.Equal(HttpStatusCode.NoContent, (await buyer.SendAsync(click)).StatusCode);

        var after = await NumbersAsync(seller);
        Assert.Equal(1, after.GetProperty("views").GetInt32());
        Assert.Equal(1, after.GetProperty("contacts").GetInt32());

        var row = after.GetProperty("listings").EnumerateArray().Single(l => l.GetProperty("id").GetGuid() == id);
        Assert.Equal(1, row.GetProperty("views").GetInt32());
        Assert.Equal(1, row.GetProperty("contacts").GetInt32());
    }

    [Fact]
    public async Task A_Seller_Cannot_Count_A_Contact_On_Their_Own_Listing()
    {
        var seller = await SignedInAsync(_factory, "Self Clicker");
        var id = await PublishedListingAsync(seller, "Midaq Alley");

        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{id}/contact-click")
        {
            Content = JsonContent.Create(new { channel = "WHATSAPP" })
        };
        request.Headers.Add("X-CSRF-Token", await Csrf.TokenAsync(seller));
        Assert.Equal(HttpStatusCode.BadRequest, (await seller.SendAsync(request)).StatusCode);

        Assert.Equal(0, (await NumbersAsync(seller)).GetProperty("contacts").GetInt32());
    }

    [Fact]
    public async Task One_Seller_Never_Sees_Another_Sellers_Numbers()
    {
        var first = await SignedInAsync(_factory, "First Seller");
        var second = await SignedInAsync(_factory, "Second Seller");
        var id = await PublishedListingAsync(first, "The Harafish");

        var mine = await NumbersAsync(second);
        Assert.Equal(0, mine.GetProperty("listings").GetArrayLength());
        Assert.DoesNotContain(id, mine.GetProperty("listings").EnumerateArray()
            .Select(l => l.GetProperty("id").GetGuid()));
    }
}
