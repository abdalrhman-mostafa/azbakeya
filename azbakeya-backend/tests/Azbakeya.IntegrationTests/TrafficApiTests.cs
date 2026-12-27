using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The traffic counter behind /admin/live.
///
/// The point of counting on the server is that a blocked script cannot hide a visit, so the tests
/// are about what is recorded and what is not: a reader's page view is one row, a robot's is none, a
/// path that is not a path is none, and the numbers are the admin's alone.
/// </summary>
[Collection("serial-content-checks")]
public class TrafficApiTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";
    private const string ReaderAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";

    private readonly ApiFactory _factory;

    public TrafficApiTests(ApiFactory factory) => _factory = factory;

    private static async Task<int> RowsForAsync(string path)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand("select count(*)::int from core.page_views where path = @path", connection);
        command.Parameters.AddWithValue("path", path);
        return (int)(await command.ExecuteScalarAsync())!;
    }

    private static async Task<HttpResponseMessage> HitAsync(HttpClient client, string path, string agent, string? referrer = null, Guid? session = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/traffic/hit")
        {
            Content = JsonContent.Create(new { path, referrer, session = (session ?? Guid.NewGuid()).ToString(), device = "mobile" })
        };
        request.Headers.Add("User-Agent", agent);
        return await client.SendAsync(request);
    }

    [Fact]
    public async Task A_Reader_Is_Counted_And_A_Robot_Is_Not()
    {
        var path = $"/traffic-test-{Guid.NewGuid():N}";
        var client = _factory.CreateClient();

        var reader = await HitAsync(client, path, ReaderAgent, "https://www.facebook.com/groups/123/posts/9");
        Assert.Equal(HttpStatusCode.NoContent, reader.StatusCode);
        Assert.Equal(1, await RowsForAsync(path));

        var robot = await HitAsync(client, path, "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)");
        Assert.Equal(HttpStatusCode.NoContent, robot.StatusCode);
        Assert.Equal(1, await RowsForAsync(path));
    }

    [Fact]
    public async Task A_Path_That_Is_Not_A_Path_Is_Not_Recorded()
    {
        var client = _factory.CreateClient();
        var response = await HitAsync(client, "https://somewhere.example/evil", ReaderAgent);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(0, await RowsForAsync("https://somewhere.example/evil"));
    }

    [Fact]
    public async Task The_Referrer_Is_Kept_As_A_Host_And_Our_Own_Pages_Are_Direct()
    {
        var path = $"/traffic-ref-{Guid.NewGuid():N}";
        var client = _factory.CreateClient();
        await HitAsync(client, path, ReaderAgent, "https://www.facebook.com/groups/123/posts/9?ref=share");
        await HitAsync(client, path, ReaderAgent, "https://azbakeya.com/browse");

        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "select coalesce(referrer_host, 'null') from core.page_views where path = @path order by id", connection);
        command.Parameters.AddWithValue("path", path);
        await using var reader = await command.ExecuteReaderAsync();
        var hosts = new List<string>();
        while (await reader.ReadAsync()) hosts.Add(reader.GetString(0));

        Assert.Equal(new[] { "www.facebook.com", "null" }, hosts);
    }

    [Fact]
    public async Task The_Numbers_Are_The_Admin_Only()
    {
        var anonymous = _factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/admin/traffic/live")).StatusCode);

        var member = _factory.CreateClient();
        var email = $"traffic-{Guid.NewGuid():N}@example.com";
        await member.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Traffic Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync("/api/admin/traffic/live")).StatusCode);
    }

    [Fact]
    public async Task An_Admin_Sees_The_Visit_That_Was_Just_Recorded()
    {
        var path = $"/traffic-admin-{Guid.NewGuid():N}";
        var client = _factory.CreateClient();
        // Five reads, so this path is at the top of today's list whatever else the suite recorded.
        for (var i = 0; i < 5; i++) await HitAsync(client, path, ReaderAgent);

        var email = $"traffic-admin-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Traffic Admin",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);

        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand(
                "update auth.users set account_type = 'ADMIN' where email = @email", connection);
            command.Parameters.AddWithValue("email", email);
            await command.ExecuteNonQueryAsync();
        }

        var live = await client.GetAsync("/api/admin/traffic/live");
        Assert.Equal(HttpStatusCode.OK, live.StatusCode);

        var body = await live.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("viewsToday").GetInt32() >= 1);
        var pages = body.GetProperty("topPages").EnumerateArray()
            .Select(row => row.GetProperty("path").GetString()).ToList();
        Assert.Contains(path, pages);
    }
}
