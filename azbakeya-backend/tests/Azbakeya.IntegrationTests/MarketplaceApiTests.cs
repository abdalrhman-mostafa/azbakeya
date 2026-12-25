using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

public class MarketplaceApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public MarketplaceApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> SignedInAsync(ApiFactory factory, string accountType = "INDIVIDUAL")
    {
        var client = factory.CreateClient();
        var email = $"mkt-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Marketplace Tester",
            email,
            password = "Passw0rd1",
            accountType,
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

    private static async Task<Guid> CreateListingAsync(HttpClient client, string? title = null, decimal? price = 120m,
        string listingType = "SALE", int quantity = 2, bool publish = true)
    {
        var token = await CsrfAsync(client);
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title = title ?? $"كتاب تجريبي {Guid.NewGuid():N}",
                authorText = "نجيب محفوظ",
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType,
                condition = "GOOD",
                description = "نسخة جيدة",
                priceEgp = price,
                quantity,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", token);
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        // A listing is born a draft; a test that wants it on Browse publishes it like the site does.
        if (publish) await ListingPublish.PublishAsync(client, id);
        return id;
    }

    [Fact]
    public async Task Genres_Are_Seeded()
    {
        var client = _factory.CreateClient();
        var body = await client.GetFromJsonAsync<JsonElement>("/api/genres");
        Assert.True(body.GetProperty("items").GetArrayLength() >= 12);
    }

    [Fact]
    public async Task Genres_Come_Back_In_Importance_Order()
    {
        var client = _factory.CreateClient();
        var body = await client.GetFromJsonAsync<JsonElement>("/api/genres");
        var genres = body.GetProperty("items").EnumerateArray().ToList();

        // The six the browse filter shows before See more, which is the editorial order rather than
        // whatever has stock on the day.
        Assert.Equal(
            new[] { "fiction", "fantasy", "science-fiction", "horror", "mystery-thriller", "romance" },
            genres.Take(6).Select(genre => genre.GetProperty("slug").GetString()).ToArray());

        // Every genre carries a rank, and the list arrives sorted by it.
        var ranks = genres.Select(genre => genre.GetProperty("importanceRank").GetInt16()).ToList();
        Assert.All(ranks, rank => Assert.True(rank > 0));
        Assert.Equal(ranks.OrderBy(rank => rank).ToList(), ranks);
    }

    [Fact]
    public async Task Create_Listing_Requires_Auth()
    {
        var client = _factory.CreateClient();
        var token = await CsrfAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new { title = "x", genreId = 1, governorateId = 1, districtId = 1 })
        };
        request.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task Seller_Creates_Reads_And_Edits_A_Listing()
    {
        var (client, userId) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(client, "أولاد حارتنا", 180m);

        var detail = await client.GetFromJsonAsync<JsonElement>($"/api/listings/{id}");
        var listing = detail.GetProperty("listing");
        Assert.Equal("أولاد حارتنا", listing.GetProperty("title").GetString());
        Assert.Equal(userId.ToString(), listing.GetProperty("sellerId").GetString());
        Assert.Equal("ACTIVE", listing.GetProperty("status").GetString());

        var token = await CsrfAsync(client);
        var patch = new HttpRequestMessage(HttpMethod.Patch, $"/api/listings/{id}")
        {
            Content = JsonContent.Create(new { priceEgp = 200m, quantity = 3 })
        };
        patch.Headers.Add("X-CSRF-Token", token);
        var patched = await client.SendAsync(patch);
        Assert.Equal(HttpStatusCode.OK, patched.StatusCode);
        var patchedBody = await patched.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(200m, patchedBody.GetProperty("listing").GetProperty("priceEgp").GetDecimal());
        Assert.Equal(3, patchedBody.GetProperty("listing").GetProperty("quantity").GetInt32());
    }

    [Fact]
    public async Task Another_Seller_Cannot_Edit_Or_Change_Status()
    {
        var (owner, _) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(owner);

        var (intruder, _) = await SignedInAsync(_factory);
        var token = await CsrfAsync(intruder);

        var patch = new HttpRequestMessage(HttpMethod.Patch, $"/api/listings/{id}")
        {
            Content = JsonContent.Create(new { priceEgp = 1m })
        };
        patch.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.SendAsync(patch)).StatusCode);

        var status = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{id}/status")
        {
            Content = JsonContent.Create(new { status = "SOLD" })
        };
        status.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.SendAsync(status)).StatusCode);
    }

    [Fact]
    public async Task Status_Transitions_Are_Enforced()
    {
        var (client, _) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(client);
        var token = await CsrfAsync(client);

        async Task<HttpResponseMessage> SetStatus(string status)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{id}/status")
            {
                Content = JsonContent.Create(new { status })
            };
            request.Headers.Add("X-CSRF-Token", token);
            return await client.SendAsync(request);
        }

        Assert.Equal(HttpStatusCode.OK, (await SetStatus("SOLD")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await SetStatus("ACTIVE")).StatusCode);
    }

    [Fact]
    public async Task Sale_Listing_Without_Price_Is_Rejected()
    {
        var (client, _) = await SignedInAsync(_factory);
        var token = await CsrfAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title = "بلا سعر",
                language = "ar",
                genreId = 1,
                governorateId = 1,
                districtId = 1,
                listingType = "SALE",
                condition = "GOOD",
                quantity = 1,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task Search_Finds_Listings_By_Arabic_Title_And_Filters()
    {
        var (client, _) = await SignedInAsync(_factory);
        var marker = $"رواية{Guid.NewGuid():N}"[..18];
        await CreateListingAsync(client, $"{marker} الخاصة", 90m);

        var byText = await client.GetFromJsonAsync<JsonElement>($"/api/listings?q={Uri.EscapeDataString(marker)}");
        Assert.True(byText.GetProperty("total").GetInt32() >= 1);

        // A reader who types a word from the middle of a title is looking for the book, not for a
        // word that starts the title. Prefix matching alone found nothing here.
        var middle = marker[6..];
        var byMiddle = await client.GetFromJsonAsync<JsonElement>($"/api/listings?q={Uri.EscapeDataString(middle)}");
        Assert.True(byMiddle.GetProperty("total").GetInt32() >= 1);

        // And a wildcard character is a character, not an instruction to return the catalogue.
        var wildcard = await client.GetFromJsonAsync<JsonElement>("/api/listings?q=%25");
        Assert.Equal(0, wildcard.GetProperty("total").GetInt32());

        var tooCheap = await client.GetFromJsonAsync<JsonElement>("/api/listings?minPrice=999999");
        Assert.Equal(0, tooCheap.GetProperty("total").GetInt32());

        var paged = await client.GetFromJsonAsync<JsonElement>("/api/listings?page=1&pageSize=2&sort=price_asc");
        Assert.True(paged.GetProperty("items").GetArrayLength() <= 2);
        Assert.Equal(2, paged.GetProperty("pageSize").GetInt32());
    }

    [Fact]
    public async Task A_Seller_Filter_That_Is_Not_An_Id_Returns_Nothing_Instead_Of_Everything()
    {
        // /sellers/1 asks for one seller's stock. Answering with the whole catalogue would show a
        // visitor every listing on the site under a seller that does not exist.
        var (client, _) = await SignedInAsync(_factory);
        await CreateListingAsync(client, "A seller filter test copy", 60m);

        var malformed = await client.GetAsync("/api/listings?sellerId=1");
        Assert.Equal(HttpStatusCode.BadRequest, malformed.StatusCode);

        var unknown = await client.GetFromJsonAsync<JsonElement>($"/api/listings?sellerId={Guid.NewGuid()}");
        Assert.Equal(0, unknown.GetProperty("total").GetInt32());
        Assert.Empty(unknown.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task Photos_Get_A_Working_Upload_Target_When_R2_Is_Not_Configured()
    {
        // The test host runs in Development, where an unconfigured server keeps uploads on local
        // disk and serves them itself, so a checkout with no bucket can still list a book with
        // photos. Outside Development the same request answers 503 (see S3ObjectStorageTests).
        var (client, _) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(client);
        var token = await CsrfAsync(client);

        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{id}/photos/presign")
        {
            Content = JsonContent.Create(new { contentType = "image/jpeg", sizeBytes = 1024 })
        };
        request.Headers.Add("X-CSRF-Token", token);
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.StartsWith("/api/dev/uploads/", body.GetProperty("uploadUrl").GetString());
        Assert.StartsWith("/api/dev/uploads/", body.GetProperty("publicUrl").GetString());
    }

    [Fact]
    public async Task Favorites_Add_List_And_Remove()
    {
        var (owner, _) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(owner);

        var (buyer, _) = await SignedInAsync(_factory);
        var token = await CsrfAsync(buyer);

        var add = new HttpRequestMessage(HttpMethod.Put, $"/api/favorites/{id}");
        add.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.NoContent, (await buyer.SendAsync(add)).StatusCode);

        var list = await buyer.GetFromJsonAsync<JsonElement>("/api/favorites");
        Assert.Equal(1, list.GetProperty("total").GetInt32());

        var remove = new HttpRequestMessage(HttpMethod.Delete, $"/api/favorites/{id}");
        remove.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.NoContent, (await buyer.SendAsync(remove)).StatusCode);

        var after = await buyer.GetFromJsonAsync<JsonElement>("/api/favorites");
        Assert.Equal(0, after.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Chat_Conversation_And_Messages_Between_Buyer_And_Seller()
    {
        var (seller, sellerId) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(seller);

        var (buyer, buyerId) = await SignedInAsync(_factory);
        var token = await CsrfAsync(buyer);

        var start = new HttpRequestMessage(HttpMethod.Post, "/api/chat/conversations")
        {
            Content = JsonContent.Create(new { listingId = id })
        };
        start.Headers.Add("X-CSRF-Token", token);
        var started = await buyer.SendAsync(start);
        Assert.Equal(HttpStatusCode.OK, started.StatusCode);
        var conversationId = (await started.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("conversationId").GetString();

        var send = new HttpRequestMessage(HttpMethod.Post, $"/api/chat/conversations/{conversationId}/messages")
        {
            Content = JsonContent.Create(new { body = "هل الكتاب متوفر؟" })
        };
        send.Headers.Add("X-CSRF-Token", token);
        Assert.Equal(HttpStatusCode.Created, (await buyer.SendAsync(send)).StatusCode);

        var sellerConversations = await seller.GetFromJsonAsync<JsonElement>("/api/chat/conversations");
        var first = sellerConversations.GetProperty("items")[0];
        Assert.Equal(1, first.GetProperty("unread").GetInt32());
        Assert.Equal(buyerId.ToString(), first.GetProperty("counterpartId").GetString());

        var messages = await seller.GetFromJsonAsync<JsonElement>($"/api/chat/conversations/{conversationId}/messages");
        Assert.Equal("هل الكتاب متوفر؟", messages.GetProperty("items")[0].GetProperty("body").GetString());

        var read = new HttpRequestMessage(HttpMethod.Post, $"/api/chat/conversations/{conversationId}/read");
        read.Headers.Add("X-CSRF-Token", await CsrfAsync(seller));
        Assert.Equal(HttpStatusCode.NoContent, (await seller.SendAsync(read)).StatusCode);

        var afterRead = await seller.GetFromJsonAsync<JsonElement>("/api/chat/conversations");
        Assert.Equal(0, afterRead.GetProperty("items")[0].GetProperty("unread").GetInt32());
        Assert.NotEqual(sellerId, buyerId);
    }

    [Fact]
    public async Task Chat_Rejects_Outsiders()
    {
        var (seller, _) = await SignedInAsync(_factory);
        var id = await CreateListingAsync(seller);

        var (buyer, _) = await SignedInAsync(_factory);
        var token = await CsrfAsync(buyer);
        var start = new HttpRequestMessage(HttpMethod.Post, "/api/chat/conversations")
        {
            Content = JsonContent.Create(new { listingId = id })
        };
        start.Headers.Add("X-CSRF-Token", token);
        var conversationId = (await (await buyer.SendAsync(start)).Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("conversationId").GetString();

        var (outsider, _) = await SignedInAsync(_factory);
        Assert.Equal(HttpStatusCode.NotFound,
            (await outsider.GetAsync($"/api/chat/conversations/{conversationId}/messages")).StatusCode);
    }
}
