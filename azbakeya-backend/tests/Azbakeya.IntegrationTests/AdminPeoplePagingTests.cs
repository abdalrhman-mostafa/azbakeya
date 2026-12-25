using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The People tab pages through the accounts a window at a time.
///
/// The tab used to show the 25 newest accounts and nothing else, so anyone older was reachable only
/// by typing their name. This walks the list the way the console now does, three windows of 25 over
/// 60 accounts, and holds it to the only thing that matters: every account appears once, none twice,
/// and none is missing.
/// </summary>
[Collection("serial-admin-roles")]
public class AdminPeoplePagingTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public AdminPeoplePagingTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId, string Email)> RegisterAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"people-paging-admin-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "People Paging Admin",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!);

        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "update auth.users set account_type = 'ADMIN' where id = @id", connection);
        command.Parameters.AddWithValue("id", id);
        Assert.Equal(1, await command.ExecuteNonQueryAsync());
        return (client, id, email);
    }

    /// <summary>Sixty accounts, inserted directly: this is about the list, not about signup.</summary>
    private static async Task<List<Guid>> SeedAccountsAsync(string prefix)
    {
        var ids = new List<Guid>();
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        for (var i = 0; i < 60; i++)
        {
            await using var command = new NpgsqlCommand("""
                insert into auth.users (full_name, email, account_type, account_status, created_at)
                values (@name, @email, 'INDIVIDUAL', 'ACTIVE', now() - (@age || ' minutes')::interval)
                returning id
                """, connection);
            command.Parameters.AddWithValue("name", $"Paging Person {i:00}");
            command.Parameters.AddWithValue("email", $"{prefix}-{i:00}@example.com");
            command.Parameters.AddWithValue("age", 60 - i);
            ids.Add((Guid)(await command.ExecuteScalarAsync())!);
        }
        return ids;
    }

    private static async Task CleanupAsync(IEnumerable<Guid> ids)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        foreach (var id in ids)
        {
            await using var command = new NpgsqlCommand("delete from auth.users where id = @id", connection);
            command.Parameters.AddWithValue("id", id);
            await command.ExecuteNonQueryAsync();
        }
    }

    private static async Task<List<Guid>> PageAsync(HttpClient client, string query, int limit, int offset)
    {
        var response = await client.GetAsync(
            $"/api/moderation/admin/users?q={Uri.EscapeDataString(query)}&limit={limit}&offset={offset}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(offset, body.GetProperty("offset").GetInt32());
        Assert.Equal(limit, body.GetProperty("limit").GetInt32());
        return body.GetProperty("items").EnumerateArray()
            .Select(item => Guid.Parse(item.GetProperty("id").GetString()!))
            .ToList();
    }

    [Fact]
    public async Task Three_Windows_Over_Sixty_Accounts_Cover_Every_Account_Once()
    {
        var prefix = $"people-paging-{Guid.NewGuid():N}";
        var (client, adminId, _) = await RegisterAsync(_factory);
        var seeded = await SeedAccountsAsync(prefix);
        try
        {
            // The search box is the same route with a query, so every window is asked for by the
            // prefix and no other account can wander into the assertion.
            var first = await PageAsync(client, prefix, 25, 0);
            var second = await PageAsync(client, prefix, 25, 25);
            var third = await PageAsync(client, prefix, 25, 50);

            Assert.Equal(25, first.Count);
            Assert.Equal(25, second.Count);
            Assert.Equal(10, third.Count);

            var walked = first.Concat(second).Concat(third).ToList();
            Assert.Equal(60, walked.Count);
            Assert.Equal(60, walked.Distinct().Count());            // none twice
            Assert.Empty(seeded.Except(walked));                    // none missing

            // The last window is short, which is what tells the console to stop offering "more".
            Assert.True(third.Count < 25);

            // And the same account is not on two pages, which is what an offset that was ignored
            // would produce.
            Assert.Empty(first.Intersect(second));
            Assert.Empty(second.Intersect(third));
        }
        finally
        {
            await CleanupAsync(seeded.Append(adminId));
        }
    }

    [Fact]
    public async Task The_Offset_Is_Clamped_And_A_Window_Can_Be_Asked_For_On_Its_Own()
    {
        var (client, adminId, email) = await RegisterAsync(_factory);
        try
        {
            // A negative offset is read as the start, and an oversized window is clamped to 100,
            // rather than failing: the console never sends either, and a hand-written query should
            // not be able to ask for the whole table.
            var response = await client.GetAsync("/api/moderation/admin/users?limit=5000&offset=-10");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(100, body.GetProperty("limit").GetInt32());
            Assert.Equal(0, body.GetProperty("offset").GetInt32());

            // The account that just registered is in the list, so a single window still works.
            var items = body.GetProperty("items").EnumerateArray().ToList();
            Assert.Contains(items, item => item.GetProperty("email").GetString() == email);
        }
        finally
        {
            await CleanupAsync(new[] { adminId });
        }
    }
}
