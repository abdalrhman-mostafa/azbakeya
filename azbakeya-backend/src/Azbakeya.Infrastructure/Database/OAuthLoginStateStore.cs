using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

/// <summary>
/// The in-flight OAuth round trips. Stored in Postgres rather than in a cookie so two API
/// instances behind one load balancer can finish the same sign-in, and so the state is spent the
/// moment the callback reads it.
/// </summary>
public sealed class OAuthLoginStateStore : IOAuthLoginStateStore
{
    private readonly IDbConnectionFactory _factory;

    public OAuthLoginStateStore(IDbConnectionFactory factory) => _factory = factory;

    public async Task CreateAsync(string state, string codeVerifier, string? returnTo, DateTimeOffset expiresAt, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into auth.oauth_states (state, code_verifier, return_to, expires_at)
            values (@state, @codeVerifier, @returnTo, @expiresAt)
            on conflict (state) do nothing
            """, new { state, codeVerifier, returnTo, expiresAt });
    }

    public async Task<OAuthLoginState?> ConsumeAsync(string state, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<OAuthLoginState>("""
            update auth.oauth_states
               set consumed_at = @now
             where state = @state
               and consumed_at is null
               and expires_at > @now
            returning state as State, code_verifier as CodeVerifier, return_to as ReturnTo
            """, new { state, now });
    }
}
