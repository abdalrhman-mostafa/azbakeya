using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// Following a shop, against the real database: one reader follows, the count goes up, a second
/// click changes nothing, several readers add up, unfollowing takes one away again, and a reader who
/// is not signed in is refused rather than quietly ignored.
///
/// The number is the whole feature as far as the page is concerned, so every test that changes a
/// follow also reads the count back from the shop's public profile - the same read the page makes -
/// rather than trusting the answer the write returned.
/// </summary>
public class BookstoreFollowTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public BookstoreFollowTests(ApiFactory factory) => _factory = factory;

    /* ------------------------------------------------------------------ helpers */

    private static async Task<(HttpClient Client, Guid UserId)> RegisterAsync(ApiFactory factory,
        string accountType = "INDIVIDUAL")
    {
        var client = factory.CreateClient();
        var email = $"follow-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Follow Tester",
            email,
            password = "Passw0rd1",
            accountType,
            storeName = accountType == "BOOKSTORE" ? "مكتبة المتابعة" : null,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    /// <summary>A shop that exists as a profile, which is what a follow points at.</summary>
    private static async Task<(HttpClient Client, Guid StoreId)> StoreAsync(ApiFactory factory)
    {
        var (client, userId) = await RegisterAsync(factory, "BOOKSTORE");
        var saved = await SendAsync(client, HttpMethod.Put, "/api/bookstores/me",
            new { storeName = "مكتبة المتابعة" });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        return (client, userId);
    }

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method,
        string path, object? body = null)
    {
        var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode} {response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement.Clone();
    }

    private static async Task<JsonElement> FollowAsync(HttpClient client, Guid storeId) =>
        await ReadJsonAsync(await SendAsync(client, HttpMethod.Put, $"/api/bookstores/{storeId}/follow"));

    private static async Task<JsonElement> UnfollowAsync(HttpClient client, Guid storeId) =>
        await ReadJsonAsync(await SendAsync(client, HttpMethod.Delete, $"/api/bookstores/{storeId}/follow"));

    /// <summary>The shop as any visitor reads it: the count, and whether the caller follows it.</summary>
    private static async Task<JsonElement> ProfileAsync(HttpClient client, Guid storeId) =>
        await client.GetFromJsonAsync<JsonElement>($"/api/bookstores/{storeId}");

    /* ------------------------------------------------------------------ the tests */

    [Fact]
    public async Task Following_A_Shop_Adds_One_Follower()
    {
        var (storeClient, storeId) = await StoreAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);

        var answer = await FollowAsync(reader, storeId);
        Assert.True(answer.GetProperty("following").GetBoolean());
        Assert.Equal(1, answer.GetProperty("followerCount").GetInt32());

        // The page's own read agrees with the write's answer.
        var profile = await ProfileAsync(reader, storeId);
        Assert.Equal(1, profile.GetProperty("followerCount").GetInt32());
        Assert.True(profile.GetProperty("following").GetBoolean());

        // The shop reads the same number, and is not one of its own followers.
        var asStore = await ProfileAsync(storeClient, storeId);
        Assert.Equal(1, asStore.GetProperty("followerCount").GetInt32());
        Assert.False(asStore.GetProperty("following").GetBoolean());
    }

    [Fact]
    public async Task Following_Twice_Is_One_Follower_And_Not_An_Error()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);

        var first = await FollowAsync(reader, storeId);
        var second = await FollowAsync(reader, storeId);

        Assert.True(second.GetProperty("following").GetBoolean());
        Assert.Equal(1, first.GetProperty("followerCount").GetInt32());
        Assert.Equal(1, second.GetProperty("followerCount").GetInt32());
        Assert.Equal(1, (await ProfileAsync(reader, storeId)).GetProperty("followerCount").GetInt32());
    }

    [Fact]
    public async Task Unfollowing_Takes_The_Follower_Away()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);
        await FollowAsync(reader, storeId);

        var answer = await UnfollowAsync(reader, storeId);
        Assert.False(answer.GetProperty("following").GetBoolean());
        Assert.Equal(0, answer.GetProperty("followerCount").GetInt32());

        var profile = await ProfileAsync(reader, storeId);
        Assert.Equal(0, profile.GetProperty("followerCount").GetInt32());
        Assert.False(profile.GetProperty("following").GetBoolean());
    }

    [Fact]
    public async Task Unfollowing_A_Shop_That_Was_Never_Followed_Is_Not_An_Error()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);

        var response = await SendAsync(reader, HttpMethod.Delete, $"/api/bookstores/{storeId}/follow");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var answer = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(answer.GetProperty("following").GetBoolean());
        Assert.Equal(0, answer.GetProperty("followerCount").GetInt32());
    }

    [Fact]
    public async Task The_Count_Adds_Up_Across_Readers_And_Falls_Back_One_At_A_Time()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var readers = new List<HttpClient>();
        for (var i = 0; i < 3; i++) readers.Add((await RegisterAsync(_factory)).Client);

        foreach (var reader in readers) await FollowAsync(reader, storeId);
        Assert.Equal(3, (await ProfileAsync(readers[0], storeId)).GetProperty("followerCount").GetInt32());

        await UnfollowAsync(readers[1], storeId);
        var after = await ProfileAsync(readers[0], storeId);
        Assert.Equal(2, after.GetProperty("followerCount").GetInt32());
        // The two who are still following see themselves as following, and the one who left does not.
        Assert.True((await ProfileAsync(readers[0], storeId)).GetProperty("following").GetBoolean());
        Assert.False((await ProfileAsync(readers[1], storeId)).GetProperty("following").GetBoolean());
    }

    [Fact]
    public async Task A_Reader_Who_Is_Not_Signed_In_Is_Refused()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var anonymous = _factory.CreateClient();

        // Signed out is 401, not a silent success: a follow that quietly did nothing would leave the
        // page showing a button that appears to work. The request carries a CSRF token the way the
        // site's own client always does, so the answer here is the authorization answer and not the
        // CSRF refusal that comes before it.
        var follow = await SendAsync(anonymous, HttpMethod.Put, $"/api/bookstores/{storeId}/follow");
        Assert.Equal(HttpStatusCode.Unauthorized, follow.StatusCode);

        var unfollow = await SendAsync(anonymous, HttpMethod.Delete, $"/api/bookstores/{storeId}/follow");
        Assert.Equal(HttpStatusCode.Unauthorized, unfollow.StatusCode);

        // The count is public, and it is unchanged.
        Assert.Equal(0, (await ProfileAsync(anonymous, storeId)).GetProperty("followerCount").GetInt32());
    }

    [Fact]
    public async Task A_Signed_Out_Reader_Is_Told_The_Count_But_Not_That_They_Follow()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);
        await FollowAsync(reader, storeId);

        var anonymous = _factory.CreateClient();
        var profile = await ProfileAsync(anonymous, storeId);
        Assert.Equal(1, profile.GetProperty("followerCount").GetInt32());
        Assert.False(profile.GetProperty("following").GetBoolean());
    }

    [Fact]
    public async Task A_Shop_Cannot_Follow_Itself()
    {
        var (storeClient, storeId) = await StoreAsync(_factory);

        var response = await SendAsync(storeClient, HttpMethod.Put, $"/api/bookstores/{storeId}/follow");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, (await ProfileAsync(storeClient, storeId)).GetProperty("followerCount").GetInt32());
    }

    [Fact]
    public async Task An_Individual_Seller_Cannot_Be_Followed()
    {
        var (_, personId) = await RegisterAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);

        // Only a shop has a store profile, and only a store profile can be followed.
        var response = await SendAsync(reader, HttpMethod.Put, $"/api/bookstores/{personId}/follow");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task A_Short_Address_Works_Percent_Encoded_As_A_Browser_Sends_It()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var profile = await ProfileAsync(_factory.CreateClient(), storeId);
        var slug = profile.GetProperty("slug").GetString()!;

        // A shop named in Arabic has an Arabic address, and every client that builds the URL - the
        // site's own server render included - percent-encodes it. The address has to answer both
        // ways, or a shop's page is a 404 to the site that printed the address.
        var encoded = Uri.EscapeDataString(slug);
        Assert.NotEqual(slug, encoded);

        var bySlug = await _factory.CreateClient()
            .GetFromJsonAsync<JsonElement>($"/api/bookstores/by-slug/{encoded}");
        Assert.Equal(storeId, Guid.Parse(bySlug.GetProperty("userId").GetString()!));
    }

    [Fact]
    public async Task A_Shop_Is_Followed_By_Its_Short_Address_Too()
    {
        var (_, storeId) = await StoreAsync(_factory);
        var (reader, _) = await RegisterAsync(_factory);
        await FollowAsync(reader, storeId);

        var byId = await ProfileAsync(reader, storeId);
        // The short address is assigned when the store profile is saved.
        var slug = byId.GetProperty("slug").GetString();
        Assert.False(string.IsNullOrWhiteSpace(slug));

        // The shop's page is reached by the short address it prints, and it carries the same number.
        var bySlug = await reader.GetFromJsonAsync<JsonElement>($"/api/bookstores/by-slug/{slug}");
        Assert.Equal(1, bySlug.GetProperty("followerCount").GetInt32());
        Assert.True(bySlug.GetProperty("following").GetBoolean());
    }
}
