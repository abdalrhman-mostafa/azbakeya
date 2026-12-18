using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class SessionRepository : ISessionRepository
{
    private readonly IDbConnectionFactory _factory;

    public SessionRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task CreateAsync(Guid userId, string tokenHash, DateTimeOffset expiresAt, string? userAgent, string? ip, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into auth.user_sessions (user_id, refresh_token_hash, user_agent, ip_address, expires_at)
            values (@userId, @tokenHash, @userAgent, case when @ip is null then null else cast(@ip as inet) end, @expiresAt)
            """, new { userId, tokenHash, userAgent, ip, expiresAt });
    }

    public async Task<ActiveSession?> FindActiveAsync(string tokenHash, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<ActiveSession>("""
            select id as SessionId, user_id as UserId, expires_at as ExpiresAt
              from auth.user_sessions
             where refresh_token_hash = @tokenHash and revoked_at is null and expires_at > @now
            """, new { tokenHash, now });
    }

    public async Task RevokeAsync(string tokenHash, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            update auth.user_sessions set revoked_at = @now
             where refresh_token_hash = @tokenHash and revoked_at is null
            """, new { tokenHash, now });
    }

    public async Task RevokeAllForUserAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            update auth.user_sessions set revoked_at = @now
             where user_id = @userId and revoked_at is null
            """, new { userId, now });
    }
}
