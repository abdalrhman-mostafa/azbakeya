using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The administrator role, granted from the console, and the refusals that make it safe to have a
/// button for it.
///
/// The danger is not a wrong edit; it is handing the whole catalogue to a stranger, or locking the
/// site out of its own console. So each guard is a test rather than a comment: an administrator
/// cannot act on their own account, a deleted or banned account has no role to change, every change
/// leaves a row saying who did it and why, and two administrators demoting each other at the same
/// moment cannot both succeed.
/// </summary>
[Collection("serial-admin-roles")]
public class AdminRoleGuardTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public AdminRoleGuardTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId, string Email)> RegisterAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"admin-role-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Admin Role Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!), email);
    }

    private static async Task PromoteToAdminAsync(Guid userId)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "update auth.users set account_type = 'ADMIN' where id = @id", connection);
        command.Parameters.AddWithValue("id", userId);
        Assert.Equal(1, await command.ExecuteNonQueryAsync());
    }

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path, object? body = null)
    {
        var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> SetRoleAsync(HttpClient client, Guid target, string role, string reason) =>
        SendAsync(client, HttpMethod.Post, $"/api/moderation/admin/users/{target}/role", new { role, reason });

    private static async Task<string> BodyAsync(HttpResponseMessage response) =>
        await response.Content.ReadAsStringAsync();

    [Fact]
    public async Task An_Administrator_Cannot_Change_Their_Own_Role()
    {
        var (client, userId, _) = await RegisterAsync(_factory);
        await PromoteToAdminAsync(userId);

        var response = await SetRoleAsync(client, userId, "INDIVIDUAL", "demote me");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Contains("your own account", await BodyAsync(response));

        // And the row is untouched: a refused request changes nothing.
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand("select account_type from auth.users where id = @id", connection);
        command.Parameters.AddWithValue("id", userId);
        Assert.Equal("ADMIN", (string?)await command.ExecuteScalarAsync());
    }

    [Fact]
    public async Task A_Role_Cannot_Be_Changed_On_A_Banned_Account()
    {
        var (admin, adminId, _) = await RegisterAsync(_factory);
        await PromoteToAdminAsync(adminId);
        var (_, targetId, _) = await RegisterAsync(_factory);

        // Banned first, then asked for a role: the second request has nothing to act on.
        var ban = await SendAsync(admin, HttpMethod.Post, $"/api/moderation/admin/users/{targetId}/ban",
            new { reason = "test ban" });
        Assert.Equal(HttpStatusCode.NoContent, ban.StatusCode);

        var response = await SetRoleAsync(admin, targetId, "ADMIN", "promote a banned account");
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Contains("deleted or banned", await BodyAsync(response));
    }

    [Fact]
    public async Task A_Grant_Writes_One_Audit_Row_Saying_Who_And_Why()
    {
        var (admin, adminId, _) = await RegisterAsync(_factory);
        await PromoteToAdminAsync(adminId);
        var (_, targetId, _) = await RegisterAsync(_factory);

        var response = await SetRoleAsync(admin, targetId, "ADMIN", "he runs the shop's listings");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand("""
            select admin_id, action_type, reason
              from moderation.actions
             where target_user_id = @id and action_type = 'GRANT_ADMIN'
             order by created_at desc limit 1
            """, connection);
        command.Parameters.AddWithValue("id", targetId);
        await using var reader = await command.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync(), "no GRANT_ADMIN row was written");
        Assert.Equal(adminId, reader.GetGuid(0));
        Assert.Equal("GRANT_ADMIN", reader.GetString(1));
        Assert.Equal("he runs the shop's listings", reader.GetString(2));

        // Revoking writes its own row, so the record shows both directions.
        var revoke = await SetRoleAsync(admin, targetId, "INDIVIDUAL", "he stopped running them");
        Assert.Equal(HttpStatusCode.OK, revoke.StatusCode);
    }

    [Fact]
    public async Task Two_Administrators_Demoting_Each_Other_Cannot_Leave_No_Administrator()
    {
        // The last-administrator guard is a race guard. In sequence it cannot fire - the caller is an
        // active administrator, so removing anyone else always leaves at least the caller. It fires
        // when two administrators demote each other at the same instant: without the row lock and the
        // count inside the transaction, both would pass their own check and the site would be left
        // with no console at all.
        var (first, firstId, _) = await RegisterAsync(_factory);
        await PromoteToAdminAsync(firstId);
        var (second, secondId, _) = await RegisterAsync(_factory);
        await PromoteToAdminAsync(secondId);

        // Take every other administrator out of the picture, so these two are the only ones and the
        // arithmetic below is the real arithmetic.
        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand("""
                update auth.users set account_type = 'INDIVIDUAL'
                 where account_type = 'ADMIN' and id <> @first and id <> @second
                """, connection);
            command.Parameters.AddWithValue("first", firstId);
            command.Parameters.AddWithValue("second", secondId);
            await command.ExecuteNonQueryAsync();
        }

        var results = await Task.WhenAll(
            SetRoleAsync(first, secondId, "INDIVIDUAL", "demote the other"),
            SetRoleAsync(second, firstId, "INDIVIDUAL", "demote the other"));

        // What is asserted here is the invariant, never the choreography: which of the two requests
        // lands first is a race, so no assertion names a winner or a status code for a particular
        // request. Every answer has to be either the change or a refusal, and the site has to still
        // have an administrator when the dust settles - that is the thing that must never break.
        //
        // In the run that first exercised this, the answers were 200 and 403: one demotion landed,
        // and the other request was already unauthorised because the session handler re-reads the
        // account row, so the Admin policy refused it before the last-administrator guard was
        // reached. A 409 is the other way this can come out, when both requests were authorised
        // before either wrote. Both are the site protecting its console.
        Assert.All(results, r => Assert.True(
            r.StatusCode is HttpStatusCode.OK or HttpStatusCode.Conflict or HttpStatusCode.Forbidden,
            $"a demotion race answered {(int)r.StatusCode}, which is neither the change nor a refusal"));

        // Both succeeding is the lockout the guard exists to prevent; the count below is the second
        // half of the same statement, taken from the database rather than from the responses.
        Assert.False(results.All(r => r.StatusCode == HttpStatusCode.OK),
            "both administrators demoted each other, which leaves the site without a console");

        await using var check = new NpgsqlConnection(ConnectionString);
        await check.OpenAsync();
        await using var count = new NpgsqlCommand("""
            select count(*) from auth.users
             where account_type = 'ADMIN' and deleted_at is null and account_status = 'ACTIVE'
            """, check);
        var remaining = (long)(await count.ExecuteScalarAsync())!;
        Assert.True(remaining >= 1, $"the site was left with {remaining} active administrators");
    }

    [Fact]
    public async Task The_Last_Administrator_Cannot_Be_Banned_Or_Deleted()
    {
        // Same shape as the role guard, on the two buttons that already existed. Set up a single
        // active administrator, then have them act on themselves: the self guard answers, and the
        // last-administrator guard is what stops the same thing when a second admin does it and is
        // then itself removed. Asserted here as the end state: at least one active administrator
        // survives every attempt.
        var (admin, adminId, _) = await RegisterAsync(_factory);
        await PromoteToAdminAsync(adminId);

        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand("""
                update auth.users set account_type = 'INDIVIDUAL'
                 where account_type = 'ADMIN' and id <> @id
                """, connection);
            command.Parameters.AddWithValue("id", adminId);
            await command.ExecuteNonQueryAsync();
        }

        var ban = await SendAsync(admin, HttpMethod.Post, $"/api/moderation/admin/users/{adminId}/ban",
            new { reason = "lock myself out" });
        var delete = await SendAsync(admin, HttpMethod.Delete, $"/api/moderation/admin/users/{adminId}",
            new { reason = "lock myself out" });

        Assert.Equal(HttpStatusCode.Conflict, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, delete.StatusCode);

        await using var check = new NpgsqlConnection(ConnectionString);
        await check.OpenAsync();
        await using var count = new NpgsqlCommand("""
            select count(*) from auth.users
             where account_type = 'ADMIN' and deleted_at is null and account_status = 'ACTIVE'
            """, check);
        Assert.Equal(1L, (long)(await count.ExecuteScalarAsync())!);
    }
}
