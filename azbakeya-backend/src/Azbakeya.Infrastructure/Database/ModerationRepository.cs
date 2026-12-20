using Azbakeya.Application.Abstractions;
using Dapper;
using Npgsql;

namespace Azbakeya.Infrastructure.Database;

public sealed class ModerationRepository : IModerationRepository
{
    private const string ReportColumns = """
        r.id AS Id, r.listing_id AS ListingId, l.title AS ListingTitle, r.reporter_id AS ReporterId,
        r.reason AS Reason, r.details AS Details, r.status AS Status, r.created_at AS CreatedAt,
        l.status AS ListingStatus
        """;

    private readonly IDbConnectionFactory _factory;

    public ModerationRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<(bool Created, ListingReport? Report)> CreateReportAsync(Guid listingId, Guid reporterId,
        string reason, string? details, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        try
        {
            var reportId = await db.QuerySingleAsync<Guid>("""
                insert into moderation.listing_reports (listing_id, reporter_id, reason, details)
                values (@listingId, @reporterId, @reason, @details)
                returning id
                """, new { listingId, reporterId, reason, details });

            var report = await db.QuerySingleAsync<ListingReport>($"""
                select {ReportColumns}
                  from moderation.listing_reports r
                  join catalog.listings l on l.id = r.listing_id
                 where r.id = @reportId
                """, new { reportId });
            return (true, report);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return (false, null);
        }
    }

    public async Task<IReadOnlyList<ListingReport>> ListReportsAsync(string? status, int limit, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<ListingReport>($"""
            select {ReportColumns}
              from moderation.listing_reports r
              join catalog.listings l on l.id = r.listing_id
             where @status::text is null or r.status = @status
             order by r.created_at desc
             limit @limit
            """, new { status, limit });
        return rows.ToList();
    }

    public async Task<ListingReport?> GetReportAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<ListingReport>($"""
            select {ReportColumns}
              from moderation.listing_reports r
              join catalog.listings l on l.id = r.listing_id
             where r.id = @id
            """, new { id });
    }

    public async Task<bool> ReviewReportAsync(Guid reportId, Guid adminId, bool valid, string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var report = await db.QuerySingleOrDefaultAsync<ListingReport>($"""
            select {ReportColumns}
              from moderation.listing_reports r
              join catalog.listings l on l.id = r.listing_id
             where r.id = @reportId for update of r
            """, new { reportId }, tx);

        if (report is null || report.Status != "OPEN") return false;

        await db.ExecuteAsync("""
            update moderation.listing_reports set status = @status where id = @reportId
            """, new { status = valid ? "REVIEWED_VALID" : "DISMISSED", reportId }, tx);

        await db.ExecuteAsync("""
            insert into moderation.actions (report_id, listing_id, admin_id, action_type, reason)
            values (@reportId, @listingId, @adminId, @actionType, @reason)
            """, new
        {
            reportId,
            listingId = report.ListingId,
            adminId,
            actionType = valid ? "HIDE_LISTING" : "DISMISS_REPORT",
            reason
        }, tx);

        if (valid)
        {
            await db.ExecuteAsync("""
                update catalog.listings set status = 'HIDDEN_UNDER_REVIEW' where id = @listingId
                """, new { listingId = report.ListingId }, tx);
        }

        tx.Commit();
        return true;
    }

    public async Task<bool> SetListingStatusAsync(Guid listingId, Guid adminId, Guid? reportId, string actionType,
        string reason, bool hide, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var affected = await db.ExecuteAsync($"""
            update catalog.listings
               set status = @status
             where id = @listingId
            """, new { status = hide ? "HIDDEN_UNDER_REVIEW" : "ACTIVE", listingId }, tx);

        if (affected == 0) return false;

        await db.ExecuteAsync("""
            insert into moderation.actions (report_id, listing_id, admin_id, action_type, reason)
            values (@reportId, @listingId, @adminId, @actionType, @reason)
            """, new { reportId, listingId, adminId, actionType, reason }, tx);

        tx.Commit();
        return true;
    }

    public async Task<bool> SetUserStatusAsync(Guid userId, Guid adminId, string actionType, string status,
        string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var affected = await db.ExecuteAsync(
            "update auth.users set account_status = @status where id = @userId", new { status, userId }, tx);

        if (affected == 0) return false;

        await db.ExecuteAsync("""
            insert into moderation.actions (target_user_id, admin_id, action_type, reason)
            values (@userId, @adminId, @actionType, @reason)
            """, new { userId, adminId, actionType, reason }, tx);

        tx.Commit();
        return true;
    }
}
