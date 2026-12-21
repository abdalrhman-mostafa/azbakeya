using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// Google sign-in can adopt an account that already claimed the same address. That account's
/// password was chosen by whoever registered the address, not by the owner, so adopting it must
/// take the password away and end the sessions the account already had. These tests drive the
/// repository method itself, then check the two consequences a person would feel: the password is
/// gone from the row, and the old password no longer signs in.
/// </summary>
public class GoogleAdoptionTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public GoogleAdoptionTests(ApiFactory factory) => _factory = factory;

    private static async Task<T?> ScalarAsync<T>(string sql, string email)
    {
        await using var connection = new NpgsqlConnection(ApiFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.AddWithValue("email", email);
        var value = await command.ExecuteScalarAsync();
        if (value is null || value is DBNull) return default;
        return (T)value;
    }

    [Fact]
    public async Task Adopting_a_password_account_clears_the_password_and_revokes_its_sessions()
    {
        var email = $"adopt-{Guid.NewGuid():N}@example.com";
        var client = _factory.CreateClient();
        var registered = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Adopted Owner",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, registered.StatusCode);

        // The account as registration leaves it: a password, and one live session.
        var password = await ScalarAsync<string>(
            "select password_hash from auth.users where email = @email", email);
        Assert.False(string.IsNullOrEmpty(password));
        var sessionsBefore = await ScalarAsync<long>(
            """
            select count(*) from auth.user_sessions s
              join auth.users u on u.id = s.user_id
             where u.email = @email and s.revoked_at is null
            """, email);
        Assert.Equal(1, sessionsBefore);

        // Google returns the same address, verified. This is the adoption.
        using var scope = _factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<IUserRepository>();
        // A subject per run: the identity table is keyed by it, and a fixed one would find the row an
        // earlier run left behind instead of adopting this account.
        var linked = await users.LinkOrCreateGoogleUserAsync(
            new GoogleUserInfo($"google-{Guid.NewGuid():N}", email, true, "Adopted Owner", null),
            DateTimeOffset.UtcNow, CancellationToken.None);
        Assert.Equal(GoogleLinkStatus.Linked, linked.Status);

        // The password the first registrant chose is gone, and so is every session they held.
        var passwordAfter = await ScalarAsync<string>(
            "select password_hash from auth.users where email = @email", email);
        Assert.True(string.IsNullOrEmpty(passwordAfter), "the adopted account kept its password");
        var sessionsAfter = await ScalarAsync<long>(
            """
            select count(*) from auth.user_sessions s
              join auth.users u on u.id = s.user_id
             where u.email = @email and s.revoked_at is null
            """, email);
        Assert.Equal(0, sessionsAfter);

        // And the old password no longer signs in, which is what the owner would try first.
        var login = await _factory.CreateClient().PostAsJsonAsync("/api/auth/login", new
        {
            email,
            password = "Passw0rd1"
        });
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
    }
}
