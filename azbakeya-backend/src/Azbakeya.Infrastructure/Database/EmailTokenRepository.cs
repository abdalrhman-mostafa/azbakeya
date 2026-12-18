using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

/// <summary>
/// Single-use links, in SQL. Both writes are one statement or one transaction, so two requests
/// cannot both spend the same token: the consume is an UPDATE ... RETURNING that only matches a
/// row nobody has spent yet.
/// </summary>
public sealed class EmailTokenRepository : IEmailTokenRepository
{
    private readonly IDbConnectionFactory _factory;

    public EmailTokenRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task IssueAsync(Guid userId, string purpose, string tokenHash, DateTimeOffset expiresAt, string? requestedIp, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // Only the newest link in an inbox works, so an older email that was forwarded on is dead.
        await db.ExecuteAsync("""
            update auth.email_tokens
               set consumed_at = now()
             where user_id = @userId and purpose = @purpose and consumed_at is null
            """, new { userId, purpose }, tx);

        await db.ExecuteAsync("""
            insert into auth.email_tokens (user_id, purpose, token_hash, expires_at, requested_ip)
            values (@userId, @purpose, @tokenHash, @expiresAt,
                    case when @requestedIp is null then null else cast(@requestedIp as inet) end)
            """, new { userId, purpose, tokenHash, expiresAt, requestedIp }, tx);

        tx.Commit();
    }

    public async Task<Guid?> ConsumeAsync(string tokenHash, string purpose, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<Guid?>("""
            update auth.email_tokens
               set consumed_at = @now
             where token_hash = @tokenHash
               and purpose = @purpose
               and consumed_at is null
               and expires_at > @now
            returning user_id
            """, new { tokenHash, purpose, now });
    }
}
