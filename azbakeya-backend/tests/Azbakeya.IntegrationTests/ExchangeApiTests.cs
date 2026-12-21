using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

public class ExchangeApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public ExchangeApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"ex-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Exchange Tester",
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

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<Guid> ListingAsync(HttpClient client, string title)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType = "EXCHANGE",
                condition = "GOOD",
                quantity = 1,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    private static async Task<(HttpResponseMessage Response, Guid Id)> ProposeAsync(
        HttpClient proposer, Guid target, Guid[] offered, decimal cash = 0m)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/exchange/proposals")
        {
            Content = JsonContent.Create(new { targetListingId = target, offeredListingIds = offered, cashDifferenceEgp = cash })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(proposer));
        var response = await proposer.SendAsync(request);
        var id = response.StatusCode == HttpStatusCode.Created
            ? Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
                .GetProperty("proposal").GetProperty("id").GetString()!)
            : Guid.Empty;
        return (response, id);
    }

    private static async Task<HttpResponseMessage> PostAsync(HttpClient client, string path)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path);
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<string> StatusAsync(HttpClient client, Guid listingId) =>
        (await client.GetFromJsonAsync<JsonElement>($"/api/listings/{listingId}"))
        .GetProperty("listing").GetProperty("status").GetString()!;

    [Fact]
    public async Task Propose_Then_Accept_Reserves_Both_Sides()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "كتاب المالك");
        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "كتاب العارض");

        var (created, proposalId) = await ProposeAsync(buyer, target, new[] { offered }, 25m);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await PostAsync(seller, $"/api/exchange/proposals/{proposalId}/accept")).StatusCode);
        Assert.Equal("RESERVED", await StatusAsync(seller, target));
        Assert.Equal("RESERVED", await StatusAsync(buyer, offered));

        var proposal = await seller.GetFromJsonAsync<JsonElement>($"/api/exchange/proposals/{proposalId}");
        Assert.Equal("ACCEPTED", proposal.GetProperty("proposal").GetProperty("status").GetString());
        Assert.Equal(25m, proposal.GetProperty("proposal").GetProperty("cashDifferenceEgp").GetDecimal());
    }

    [Fact]
    public async Task Same_Book_Cannot_Be_Committed_To_Two_Exchanges()
    {
        var sellerA = await SignedInAsync(_factory);
        var sellerB = await SignedInAsync(_factory);
        var targetA = await ListingAsync(sellerA, "هدف أ");
        var targetB = await ListingAsync(sellerB, "هدف ب");

        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "الكتاب الوحيد للعارض");

        var (_, first) = await ProposeAsync(buyer, targetA, new[] { offered });
        var (_, second) = await ProposeAsync(buyer, targetB, new[] { offered });

        Assert.Equal(HttpStatusCode.OK, (await PostAsync(sellerA, $"/api/exchange/proposals/{first}/accept")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await PostAsync(sellerB, $"/api/exchange/proposals/{second}/accept")).StatusCode);
        Assert.Equal("ACTIVE", await StatusAsync(sellerB, targetB));
    }

    [Fact]
    public async Task Target_Committed_Elsewhere_Blocks_A_Second_Accept()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف مطلوب");
        var buyerA = await SignedInAsync(_factory);
        var buyerB = await SignedInAsync(_factory);
        var offeredA = await ListingAsync(buyerA, "عرض أ");
        var offeredB = await ListingAsync(buyerB, "عرض ب");

        var (_, first) = await ProposeAsync(buyerA, target, new[] { offeredA });
        var (_, second) = await ProposeAsync(buyerB, target, new[] { offeredB });

        Assert.Equal(HttpStatusCode.OK, (await PostAsync(seller, $"/api/exchange/proposals/{first}/accept")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await PostAsync(seller, $"/api/exchange/proposals/{second}/accept")).StatusCode);
    }

    [Fact]
    public async Task Proposer_Cannot_Accept_And_Only_Receiver_Can_Decline()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف");
        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "عرض");

        var (_, proposalId) = await ProposeAsync(buyer, target, new[] { offered });

        Assert.Equal(HttpStatusCode.Forbidden, (await PostAsync(buyer, $"/api/exchange/proposals/{proposalId}/accept")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await PostAsync(buyer, $"/api/exchange/proposals/{proposalId}/decline")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PostAsync(seller, $"/api/exchange/proposals/{proposalId}/decline")).StatusCode);
    }

    [Fact]
    public async Task Completed_Exchange_Marks_Both_Listings_Exchanged()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف مكتمل");
        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "عرض مكتمل");

        var (_, proposalId) = await ProposeAsync(buyer, target, new[] { offered });
        Assert.Equal(HttpStatusCode.OK, (await PostAsync(seller, $"/api/exchange/proposals/{proposalId}/accept")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PostAsync(buyer, $"/api/exchange/proposals/{proposalId}/complete")).StatusCode);

        Assert.Equal("EXCHANGED", await StatusAsync(buyer, offered));
        Assert.Equal("EXCHANGED", await StatusAsync(seller, target));
    }

    [Fact]
    public async Task Counter_Proposal_Reverses_The_Sides()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف للتبادل");
        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "عرض أول");

        var (_, proposalId) = await ProposeAsync(buyer, target, new[] { offered });

        var sellerBook = await ListingAsync(seller, "كتاب بديل");
        var counterRequest = new HttpRequestMessage(HttpMethod.Post, $"/api/exchange/proposals/{proposalId}/counter")
        {
            Content = JsonContent.Create(new { offeredListingIds = new[] { sellerBook }, cashDifferenceEgp = -50m })
        };
        counterRequest.Headers.Add("X-CSRF-Token", await CsrfAsync(seller));
        var countered = await seller.SendAsync(counterRequest);
        Assert.Equal(HttpStatusCode.Created, countered.StatusCode);

        var counterId = (await countered.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("proposal").GetProperty("id").GetString();
        var counter = await buyer.GetFromJsonAsync<JsonElement>($"/api/exchange/proposals/{counterId}");
        Assert.Equal(-50m, counter.GetProperty("proposal").GetProperty("cashDifferenceEgp").GetDecimal());
        Assert.Equal(proposalId.ToString(), counter.GetProperty("proposal").GetProperty("parentProposalId").GetString());

        var parent = await buyer.GetFromJsonAsync<JsonElement>($"/api/exchange/proposals/{proposalId}");
        Assert.Equal("COUNTERED", parent.GetProperty("proposal").GetProperty("status").GetString());
    }

    [Fact]
    public async Task Two_Simultaneous_Accepts_Of_One_Listing_Leave_Exactly_One_Winner()
    {
        // The rule the whole exchange feature rests on: one listing, one accepted proposal, however
        // the two requests are timed. The sequential versions above are not enough - two buyers can
        // press accept in the same millisecond, and a check-then-write without the database's own
        // guard would let both through. This fires both accepts at once and reads the result back.
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف القبول المتزامن");
        var buyerA = await SignedInAsync(_factory);
        var buyerB = await SignedInAsync(_factory);
        var offeredA = await ListingAsync(buyerA, "عرض أ المتزامن");
        var offeredB = await ListingAsync(buyerB, "عرض ب المتزامن");

        var (_, first) = await ProposeAsync(buyerA, target, new[] { offeredA });
        var (_, second) = await ProposeAsync(buyerB, target, new[] { offeredB });

        // Build both requests, including their CSRF tokens, before either is sent, so the two
        // accepts differ only in which proposal they name.
        // One token for both: asking twice rotates the session's token and the first request would
        // fail the CSRF check instead of reaching the race this test is about.
        var csrf = await CsrfAsync(seller);
        var requestA = new HttpRequestMessage(HttpMethod.Post, $"/api/exchange/proposals/{first}/accept");
        requestA.Headers.Add("X-CSRF-Token", csrf);
        var requestB = new HttpRequestMessage(HttpMethod.Post, $"/api/exchange/proposals/{second}/accept");
        requestB.Headers.Add("X-CSRF-Token", csrf);

        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        async Task<HttpResponseMessage> SendWhenOpen(HttpClient client, HttpRequestMessage request)
        {
            await gate.Task;
            return await client.SendAsync(request);
        }

        var sendA = SendWhenOpen(seller, requestA);
        var sendB = SendWhenOpen(seller, requestB);
        gate.SetResult();
        var responses = await Task.WhenAll(sendA, sendB);

        var codes = responses.Select(r => (int)r.StatusCode).OrderBy(c => c).ToArray();
        Assert.True(codes.Count(c => c == 200) == 1, "codes=" + string.Join(",", codes));
        Assert.True(codes.Count(c => c == 409) == 1, "codes=" + string.Join(",", codes));

        // Exactly one proposal is ACCEPTED, and the listing is committed exactly once.
        var proposals = await seller.GetFromJsonAsync<JsonElement>("/api/exchange/proposals");
        var mine = proposals.GetProperty("items").EnumerateArray()
            .Where(p => p.GetProperty("targetListingId").GetString() == target.ToString())
            .Select(p => p.GetProperty("status").GetString())
            .ToArray();
        Assert.Equal(1, mine.Count(s => s == "ACCEPTED"));
        Assert.Equal("RESERVED", await StatusAsync(seller, target));

        // And only the winner's offered book is committed; the loser's stays on sale.
        var offeredAStatus = await StatusAsync(buyerA, offeredA);
        var offeredBStatus = await StatusAsync(buyerB, offeredB);
        Assert.Equal(1, new[] { offeredAStatus, offeredBStatus }.Count(s => s == "RESERVED"));
        Assert.Contains("ACTIVE", new[] { offeredAStatus, offeredBStatus });
    }
}
