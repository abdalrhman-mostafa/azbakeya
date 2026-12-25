using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The order of the catalogue: eight orders, the completeness partition above them, nulls last, and a
/// stable tiebreak. Every assertion here reads the order the API actually returned for a seller whose
/// listings the test created itself, so no other test's data can reach into it.
/// </summary>
public class SortOrderingTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public SortOrderingTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"sort-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Sort Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    /// <summary>
    /// One listing, with the fields the ordering cares about under the test's control. `fields` says
    /// how many of the eight completeness fields to fill: 8 is complete, anything less is thin.
    /// </summary>
    private static async Task<Guid> CreateListingAsync(
        HttpClient client, string title, decimal? price, int? pages, short? year, int fields,
        string listingType = "SALE")
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var token = await CsrfAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                authorText = fields >= 1 ? "نجيب محفوظ" : null,
                description = fields >= 2 ? "نسخة جيدة" : null,
                coverUrl = fields >= 3 ? "https://example.com/cover.jpg" : null,
                isbn13 = fields >= 4 ? ValidIsbn13() : null,
                publisher = fields >= 5 ? "دار الشروق" : null,
                pageCount = fields >= 6 ? pages : null,
                publicationYear = fields >= 7 ? year : null,
                edition = fields >= 8 ? "الطبعة الأولى" : null,
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType,
                condition = "GOOD",
                priceEgp = listingType == "EXCHANGE" ? null : price,
                quantity = 1,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", token);
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    /// <summary>The ids the API returns for one order, for one seller.</summary>
    private static async Task<(List<Guid> Ids, int Total)> OrderAsync(
        HttpClient client, Guid sellerId, string sort, int pageSize = 50, int page = 1)
    {
        var body = await client.GetFromJsonAsync<JsonElement>(
            $"/api/listings?sellerId={sellerId}&sort={sort}&page={page}&pageSize={pageSize}");
        var ids = body.GetProperty("items").EnumerateArray()
            .Select(item => Guid.Parse(item.GetProperty("id").GetString()!))
            .ToList();
        return (ids, body.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task All_eight_orders_return_what_they_say()
    {
        var (client, sellerId) = await SignedInAsync(_factory);

        // All three are complete, so the partition is neutral here and the key decides everything.
        var first = await CreateListingAsync(client, "الأول", 100m, 500, 1990, 8);
        var second = await CreateListingAsync(client, "الثاني", 300m, 100, 2020, 8);
        var third = await CreateListingAsync(client, "الثالث", 200m, 300, 2005, 8);

        Assert.Equal([third, second, first], (await OrderAsync(client, sellerId, "newest")).Ids);
        Assert.Equal([first, second, third], (await OrderAsync(client, sellerId, "oldest")).Ids);

        Assert.Equal([first, third, second], (await OrderAsync(client, sellerId, "price_asc")).Ids);
        Assert.Equal([second, third, first], (await OrderAsync(client, sellerId, "price_desc")).Ids);

        Assert.Equal([second, third, first], (await OrderAsync(client, sellerId, "pages_asc")).Ids);
        Assert.Equal([first, third, second], (await OrderAsync(client, sellerId, "pages_desc")).Ids);

        Assert.Equal([first, third, second], (await OrderAsync(client, sellerId, "published_asc")).Ids);
        Assert.Equal([second, third, first], (await OrderAsync(client, sellerId, "published_desc")).Ids);
    }

    [Fact]
    public async Task A_complete_listing_beats_a_cheaper_thin_one_under_a_price_sort()
    {
        var (client, sellerId) = await SignedInAsync(_factory);

        var thin = await CreateListingAsync(client, "رفيع", 20m, 200, 2010, 1);
        var sevenOfEight = await CreateListingAsync(client, "سبعة من ثمانية", 90m, 200, 1999, 7);
        var cheapComplete = await CreateListingAsync(client, "كامل رخيص", 350m, 200, 2001, 8);
        var dearComplete = await CreateListingAsync(client, "كامل غالي", 400m, 200, 2010, 8);

        // Complete group first, cheapest first inside it; then the thin group, cheapest first inside
        // it, where seven of eight is still thin and sits by its price.
        Assert.Equal([cheapComplete, dearComplete, thin, sevenOfEight],
            (await OrderAsync(client, sellerId, "price_asc")).Ids);
    }

    [Fact]
    public async Task The_partition_holds_inside_a_publication_sort_too()
    {
        var (client, sellerId) = await SignedInAsync(_factory);

        var thinNoYear = await CreateListingAsync(client, "رفيع بلا سنة", 20m, 200, null, 1);
        var thinWithYear = await CreateListingAsync(client, "رفيع بسنة", 90m, 200, 1999, 7);
        var older = await CreateListingAsync(client, "كامل أقدم", 350m, 200, 2001, 8);
        var newer = await CreateListingAsync(client, "كامل أحدث", 400m, 200, 2010, 8);

        // The complete pair first, newest publication first; then the thin pair, where the one with no
        // year is last because a missing year is not the newest year.
        Assert.Equal([newer, older, thinWithYear, thinNoYear],
            (await OrderAsync(client, sellerId, "published_desc")).Ids);
    }

    [Fact]
    public async Task A_listing_with_no_price_lands_last_in_a_descending_price_list()
    {
        var (client, sellerId) = await SignedInAsync(_factory);

        var cheap = await CreateListingAsync(client, "رخيص", 50m, 200, 2000, 8);
        var noPrice = await CreateListingAsync(client, "تبادل بلا سعر", null, 200, 2000, 8, "EXCHANGE");
        var dear = await CreateListingAsync(client, "غالي", 900m, 200, 2000, 8);

        // Both are complete, so this is the key's own rule: an absent price is not the cheapest, and
        // it is not the dearest either.
        Assert.Equal([dear, cheap, noPrice], (await OrderAsync(client, sellerId, "price_desc")).Ids);
        Assert.Equal([cheap, dear, noPrice], (await OrderAsync(client, sellerId, "price_asc")).Ids);
    }

    [Fact]
    public async Task The_response_says_which_listings_are_complete()
    {
        var (client, sellerId) = await SignedInAsync(_factory);

        var thin = await CreateListingAsync(client, "رفيع", 20m, 200, 2010, 1);
        var sevenOfEight = await CreateListingAsync(client, "سبعة من ثمانية", 90m, 200, 1999, 7);
        var complete = await CreateListingAsync(client, "كامل", 400m, 200, 2001, 8);

        var body = await client.GetFromJsonAsync<JsonElement>(
            $"/api/listings?sellerId={sellerId}&sort=price_asc&pageSize=50");
        var items = body.GetProperty("items").EnumerateArray().ToList();
        var flags = items.ToDictionary(
            item => Guid.Parse(item.GetProperty("id").GetString()!),
            item => item.GetProperty("complete").GetBoolean());

        // The page draws its divider where this flips, so the flag has to say exactly what the
        // ordering means by complete: all eight, or nothing.
        Assert.True(flags[complete]);
        Assert.False(flags[sevenOfEight]);
        Assert.False(flags[thin]);

        // And it agrees with the order itself: the complete one leads, even at the highest price.
        Assert.Equal(complete, Guid.Parse(items[0].GetProperty("id").GetString()!));
    }

    [Fact]
    public async Task Total_counts_every_listing_the_filters_match_not_the_page()
    {
        var (client, sellerId) = await SignedInAsync(_factory);
        await CreateListingAsync(client, "كتاب أ", 100m, 200, 2000, 8);
        await CreateListingAsync(client, "كتاب ب", 200m, 200, 2000, 8);
        await CreateListingAsync(client, "كتاب ج", 300m, 200, 2000, 8);

        var (ids, total) = await OrderAsync(client, sellerId, "price_asc", pageSize: 1);
        Assert.Single(ids);
        Assert.Equal(3, total);
    }

    [Fact]
    public async Task An_unknown_sort_is_still_refused()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/api/listings?sort=cheapest");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("errors").TryGetProperty("sort", out _));
    }

    /// <summary>A valid ISBN-13 with a fresh body, so a run never collides with an edition already stored.</summary>
    private static string ValidIsbn13()
    {
        var digits = new List<int> { 9, 7, 8 };
        var random = new Random();
        for (var i = 0; i < 9; i += 1) digits.Add(random.Next(0, 10));
        var sum = 0;
        for (var i = 0; i < 12; i += 1) sum += digits[i] * (i % 2 == 0 ? 1 : 3);
        digits.Add((10 - (sum % 10)) % 10);
        return string.Concat(digits);
    }
}
