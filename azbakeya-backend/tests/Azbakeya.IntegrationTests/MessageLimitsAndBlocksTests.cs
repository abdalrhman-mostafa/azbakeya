using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Azbakeya.Application.Abstractions;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// What stops one account from being a spam channel: a block between two people, and a daily
/// ceiling on messages, both per account and per person. The ceilings are set to two here so the
/// refusal can be seen in a handful of requests.
/// </summary>
public class MessageLimitsAndBlocksTests : IClassFixture<LimitsApiFactory>
{
    private readonly LimitsApiFactory _factory;

    public MessageLimitsAndBlocksTests(LimitsApiFactory factory) => _factory = factory;

    private sealed record Person(HttpClient Client, string Email, Guid Id);

    private async Task<Person> SignUpAsync(string label)
    {
        var email = $"{label}-{Guid.NewGuid():N}@example.com";
        var client = _factory.CreateClient();

        var token = (await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf")).GetProperty("csrfToken").GetString();
        client.DefaultRequestHeaders.Add("X-CSRF-Token", token);

        var registered = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = $"{label} Person",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, registered.StatusCode);

        var body = await registered.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!);

        // Confirmed, because messaging needs it. The claim is read from the row on every request.
        await using var connection = new NpgsqlConnection(ApiFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "update auth.users set email_verified_at = now() where id = @id", connection);
        command.Parameters.AddWithValue("id", id);
        await command.ExecuteNonQueryAsync();

        return new Person(client, email, id);
    }

    private static async Task<Guid> PublishListingAsync(Person seller)
    {
        var created = await seller.Client.PostAsJsonAsync("/api/listings", new
        {
            title = $"Limits test book {Guid.NewGuid():N}"[..30],
            authorText = "Test Author",
            language = "en",
            genreId = (short)1,
            governorateId = (short)1,
            districtId = (short)124,
            listingType = "SALE",
            condition = "GOOD",
            priceEgp = 100,
            sourceMethod = "PHOTO_MANUAL",
            quantity = 1
        });
        created.EnsureSuccessStatusCode();
        var body = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);

        var published = await seller.Client.PostAsJsonAsync($"/api/listings/{id}/status", new { status = "ACTIVE" });
        published.EnsureSuccessStatusCode();
        return id;
    }

    private static async Task<Guid> StartConversationAsync(Person buyer, Guid listingId)
    {
        var response = await buyer.Client.PostAsJsonAsync("/api/chat/conversations", new { listingId });
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return Guid.Parse(body.GetProperty("conversationId").GetString()!);
    }

    [Fact]
    public async Task A_block_stops_messages_both_ways_and_lifts_when_the_blocker_lifts_it()
    {
        var seller = await SignUpAsync("block-seller");
        var buyer = await SignUpAsync("block-buyer");
        var listing = await PublishListingAsync(seller);
        var conversation = await StartConversationAsync(buyer, listing);

        var first = await buyer.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
            new { body = "Before the block." });
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);

        var block = await seller.Client.PostAsync($"/api/users/{buyer.Id}/block", null);
        Assert.Equal(HttpStatusCode.NoContent, block.StatusCode);

        // The person who was blocked cannot write...
        var refused = await buyer.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
            new { body = "After the block." });
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);

        // ...and neither can the person who blocked, which is what makes it a block and not a filter.
        var refusedOtherWay = await seller.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
            new { body = "Replying anyway." });
        Assert.Equal(HttpStatusCode.Forbidden, refusedOtherWay.StatusCode);

        // Reading the thread they already have still works: a block is not a deletion.
        Assert.Equal(HttpStatusCode.OK,
            (await buyer.Client.GetAsync($"/api/chat/conversations/{conversation}/messages")).StatusCode);

        var unblock = await seller.Client.DeleteAsync($"/api/users/{buyer.Id}/block");
        Assert.Equal(HttpStatusCode.NoContent, unblock.StatusCode);

        var after = await buyer.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
            new { body = "After the unblock." });
        Assert.Equal(HttpStatusCode.Created, after.StatusCode);
    }

    [Fact]
    public async Task A_block_stops_a_new_thread_from_starting()
    {
        var seller = await SignUpAsync("nothread-seller");
        var buyer = await SignUpAsync("nothread-buyer");
        var listing = await PublishListingAsync(seller);

        Assert.Equal(HttpStatusCode.NoContent,
            (await buyer.Client.PostAsync($"/api/users/{seller.Id}/block", null)).StatusCode);

        var attempt = await buyer.Client.PostAsJsonAsync("/api/chat/conversations", new { listingId = listing });
        Assert.Equal(HttpStatusCode.Forbidden, attempt.StatusCode);
    }

    [Fact]
    public async Task The_daily_cap_to_one_person_refuses_cleanly_instead_of_failing()
    {
        var seller = await SignUpAsync("cap-seller");
        var buyer = await SignUpAsync("cap-buyer");
        var listing = await PublishListingAsync(seller);
        var conversation = await StartConversationAsync(buyer, listing);

        // The factory sets the per-person ceiling to two.
        for (var i = 1; i <= 2; i++)
        {
            var sent = await buyer.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
                new { body = $"Message {i}." });
            Assert.Equal(HttpStatusCode.Created, sent.StatusCode);
        }

        var refused = await buyer.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
            new { body = "One too many." });

        Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
        var body = await refused.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("this person", body.GetProperty("detail").GetString());

        // The seller can still write back: the ceiling is on the sender, not on the thread.
        var reply = await seller.Client.PostAsJsonAsync($"/api/chat/conversations/{conversation}/messages",
            new { body = "Still here." });
        Assert.Equal(HttpStatusCode.Created, reply.StatusCode);
    }
}

public sealed class LimitsApiFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Postgres", ApiFactory.ConnectionString);
        builder.UseSetting("RateLimiting:AuthPermitLimit", "1000");
        builder.UseSetting("RateLimiting:MemberWritePermitLimit", "1000");
        builder.UseSetting("Chat:Limits:MessagesPerPersonPerDay", "2");
        builder.UseSetting("Chat:Limits:MessagesPerDay", "50");
        builder.UseSetting("Google:FrontendOrigin", "http://localhost:3000");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IGoogleOAuthClient>();
            services.AddSingleton<IGoogleOAuthClient, FakeGoogleOAuthClient>();
        });
    }
}
