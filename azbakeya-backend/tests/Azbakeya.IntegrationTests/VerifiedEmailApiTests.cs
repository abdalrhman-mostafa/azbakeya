using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// What an account with an unconfirmed address may and may not do.
///
/// Until this existed the address on an account was decoration: a throwaway email and an
/// eight-character password could post listings and message sellers straight away, which is the
/// cheapest possible setup for spam, phone harvesting and fraud. Browsing, reading and managing your
/// own account stay open, because a marketplace nobody can look at is not safer. What needs a
/// confirmed address is the handful of actions that put something into the marketplace or into
/// another person's inbox.
///
/// The suite's other helpers confirm the address straight after registering (ApiFactory
/// .MarkEmailVerifiedAsync), so the rest of the tests act as ordinary verified sellers; this file is
/// the one that keeps a client unverified on purpose.
/// </summary>
public class VerifiedEmailApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public VerifiedEmailApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, string Email)> RegisterAsync(ApiFactory factory, bool verified)
    {
        var client = factory.CreateClient();
        var email = $"ve-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Verify Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        if (verified) await ApiFactory.MarkEmailVerifiedAsync(email);
        return (client, email);
    }

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    private static async Task<HttpResponseMessage> PostListingAsync(HttpClient client, string title)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                authorText = "نجيب محفوظ",
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType = "SALE",
                condition = "GOOD",
                description = "نسخة جيدة",
                priceEgp = 120m,
                quantity = 1,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> PostConversationAsync(HttpClient client, Guid listingId)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/chat/conversations")
        {
            Content = JsonContent.Create(new { listingId })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    [Fact]
    public async Task An_Unconfirmed_Address_Cannot_Post_A_Listing_And_The_Answer_Says_Why()
    {
        var (client, _) = await RegisterAsync(_factory, verified: false);

        var response = await PostListingAsync(client, $"كتاب غير مؤكد {Guid.NewGuid():N}");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        // The site shows `detail`; `code` is what a client can branch on without reading English.
        Assert.Equal("email_unverified", problem.GetProperty("code").GetString());
        Assert.Contains("Confirm your email address", problem.GetProperty("title").GetString());
        Assert.Contains("confirmed email address", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Confirming_The_Address_Lets_The_Same_Client_Post_With_No_New_Session()
    {
        var (client, email) = await RegisterAsync(_factory, verified: false);

        Assert.Equal(HttpStatusCode.Forbidden,
            (await PostListingAsync(client, $"قبل التأكيد {Guid.NewGuid():N}")).StatusCode);

        // The same cookie, nothing signed in again: the session handler re-reads the account row on
        // every request, so the confirmation takes effect on the next call.
        await ApiFactory.MarkEmailVerifiedAsync(email);

        Assert.Equal(HttpStatusCode.Created,
            (await PostListingAsync(client, $"بعد التأكيد {Guid.NewGuid():N}")).StatusCode);
    }

    [Fact]
    public async Task An_Unconfirmed_Address_Cannot_Open_A_Conversation_With_A_Seller()
    {
        var (seller, _) = await RegisterAsync(_factory, verified: true);
        var listing = await PostListingAsync(seller, $"كتاب للبيع {Guid.NewGuid():N}");
        Assert.Equal(HttpStatusCode.Created, listing.StatusCode);
        var listingId = Guid.Parse((await listing.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(seller, listingId);

        var (buyer, buyerEmail) = await RegisterAsync(_factory, verified: false);

        Assert.Equal(HttpStatusCode.Forbidden, (await PostConversationAsync(buyer, listingId)).StatusCode);

        await ApiFactory.MarkEmailVerifiedAsync(buyerEmail);
        Assert.Equal(HttpStatusCode.OK, (await PostConversationAsync(buyer, listingId)).StatusCode);
    }

    [Fact]
    public async Task Browsing_And_Reading_Stay_Open_To_An_Unconfirmed_Address()
    {
        var (client, _) = await RegisterAsync(_factory, verified: false);

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/listings")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/genres")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);

        var listing = await PostListingAsync(client, "غير مسموح");
        Assert.Equal(HttpStatusCode.Forbidden, listing.StatusCode);

        // A listing that exists is readable by the same unconfirmed account.
        var (seller, _) = await RegisterAsync(_factory, verified: true);
        var created = await PostListingAsync(seller, $"كتاب مقروء {Guid.NewGuid():N}");
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString();
        await ListingPublish.PublishAsync(seller, Guid.Parse(id!));
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/listings/{id}")).StatusCode);
    }

    [Fact]
    public async Task An_Unconfirmed_Address_Can_Still_Edit_Its_Own_Profile()
    {
        var (client, _) = await RegisterAsync(_factory, verified: false);

        var request = new HttpRequestMessage(HttpMethod.Patch, "/api/users/me")
        {
            Content = JsonContent.Create(new { fullName = "اسم مؤكد لاحقا" })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));

        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(request)).StatusCode);
    }
}
