using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The API side of the seven fixes from his hands-on test: real covers and publisher on a listing,
/// the full district list, the seller-type filter that used to empty the catalogue, and a profile
/// district that actually saves.
/// </summary>
public class SevenFixesApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public SevenFixesApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"fixes-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Fixes Tester",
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

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    private static async Task<HttpResponseMessage> PostListingAsync(HttpClient client, object body)
    {
        var token = await CsrfAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(body)
        };
        request.Headers.Add("X-CSRF-Token", token);
        return await client.SendAsync(request);
    }

    private static async Task<object> BuildListingAsync(
        HttpClient client,
        string title,
        string? publisher = null,
        string? coverUrl = null,
        string? isbn = null,
        int? pageCount = null,
        short? publicationYear = null,
        string? edition = null)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        return new
        {
            title,
            authorText = "Paulo Coelho",
            isbn13 = isbn,
            language = "en",
            genreId = 1,
            governorateId,
            districtId,
            listingType = "SALE",
            condition = "GOOD",
            description = "A clean copy.",
            publisher,
            coverUrl,
            pageCount,
            publicationYear,
            edition,
            priceEgp = 140m,
            quantity = 1,
            sourceMethod = "ISBN_SCAN"
        };
    }

    [Fact]
    public async Task Districts_Cover_Every_Governorate()
    {
        var client = _factory.CreateClient();
        var body = await client.GetFromJsonAsync<JsonElement>("/api/locations/districts");
        var items = body.GetProperty("items").EnumerateArray().ToList();

        Assert.True(items.Count >= 390, $"expected the full list, got {items.Count}");

        var perGovernorate = items
            .GroupBy(d => d.GetProperty("governorateId").GetInt32())
            .ToDictionary(g => g.Key, g => g.Count());

        Assert.Equal(27, perGovernorate.Count);
        Assert.True(perGovernorate.Values.Min() >= 6, "a governorate came back with only a handful of districts");

        var cairo = items.Where(d => d.GetProperty("governorateId").GetInt32() == 1)
            .Select(d => d.GetProperty("nameEn").GetString())
            .ToList();
        Assert.True(cairo.Count >= 40, $"Cairo has {cairo.Count} districts");
        // The dataset splits Nasr City into its two qisms.
        Assert.Contains("Nasr City 1", cairo);
        Assert.Contains("Nasr City 2", cairo);
    }

    [Fact]
    public async Task Listing_Keeps_The_Publisher_And_The_Cover()
    {
        var client = await SignedInAsync(_factory);
        var created = await PostListingAsync(client, await BuildListingAsync(
            client,
            "The Alchemist",
            publisher: "HarperOne",
            coverUrl: "https://covers.openlibrary.org/b/id/15091614-M.jpg",
            isbn: "9780062315007"));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        var body = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = body.GetProperty("listing").GetProperty("id").GetString();

        var detail = await client.GetFromJsonAsync<JsonElement>($"/api/listings/{id}");
        Assert.Equal("HarperOne", detail.GetProperty("listing").GetProperty("publisher").GetString());
        Assert.Equal(
            "https://covers.openlibrary.org/b/id/15091614-M.jpg",
            detail.GetProperty("listing").GetProperty("coverUrl").GetString());
    }

    [Fact]
    public async Task Listing_Refuses_A_Cover_That_Is_Not_Http()
    {
        var client = await SignedInAsync(_factory);
        var response = await PostListingAsync(
            client, await BuildListingAsync(client, "Bad cover", coverUrl: "javascript:alert(1)"));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("errors").TryGetProperty("coverUrl", out _));
    }

    [Fact]
    public async Task An_Active_Listing_Is_Visible_Through_The_Browse_Query()
    {
        var client = await SignedInAsync(_factory);
        var title = $"Visible {Guid.NewGuid():N}";
        // Complete, every field a seller can fill: Browse puts a complete listing above a thin one,
        // so a listing that is missing half its details is no longer the first thing a newest-first
        // page shows, and this test is about visibility, not about the partition.
        var created = await PostListingAsync(client, await BuildListingAsync(
            client,
            title,
            publisher: "HarperOne",
            coverUrl: "https://covers.openlibrary.org/b/id/15091614-M.jpg",
            isbn: "9780062315007",
            pageCount: 208,
            publicationYear: 1988,
            edition: "1st edition"));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        // A listing is born a draft, so it goes live the way the site publishes it.
        var createdId = (await created.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!;
        await ListingPublish.PublishAsync(client, Guid.Parse(createdId));

        // This is the exact query /browse sends: server-side filtering, page 1, the card page size.
        var page = await client.GetFromJsonAsync<JsonElement>(
            "/api/listings?page=1&pageSize=8&sellerType=INDIVIDUAL&sort=newest");
        var titles = page.GetProperty("items").EnumerateArray()
            .Select(i => i.GetProperty("title").GetString())
            .ToList();

        Assert.Contains(title, titles);
        Assert.True(page.GetProperty("total").GetInt32() >= 1);
    }

    [Fact]
    public async Task Profile_Update_Saves_The_District()
    {
        var client = await SignedInAsync(_factory);

        var districts = await client.GetFromJsonAsync<JsonElement>("/api/locations/districts");
        var district = districts.GetProperty("items").EnumerateArray()
            .First(d => d.GetProperty("governorateId").GetInt32() == 2);
        var districtId = district.GetProperty("id").GetInt32();

        var token = await CsrfAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Patch, "/api/users/me")
        {
            Content = JsonContent.Create(new
            {
                fullName = "Fixes Tester",
                whatsappNumber = "+201000000123",
                districtId
            })
        };
        request.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(request)).StatusCode);

        var me = await client.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.Equal(districtId, me.GetProperty("user").GetProperty("districtId").GetInt32());
        Assert.Equal("+201000000123", me.GetProperty("user").GetProperty("whatsappNumber").GetString());
    }
}
