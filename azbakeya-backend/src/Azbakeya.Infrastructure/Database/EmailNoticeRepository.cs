using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class EmailNoticeRepository : IEmailNoticeGate
{
    private readonly IDbConnectionFactory _factory;

    public EmailNoticeRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<bool> ClaimAsync(string kind, Guid subjectId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // The unique key is the lock: a second claim for the same thing returns no row.
        var claimed = await db.ExecuteScalarAsync<bool>("""
            insert into notify.email_notices (kind, subject_id)
            values (@kind, @subjectId)
            on conflict (kind, subject_id) do nothing
            returning true
            """, new { kind, subjectId });
        return claimed;
    }
}
