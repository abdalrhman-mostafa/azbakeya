using System.Data;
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

    /// <summary>
    /// The listing as it stood before an admin's edit, for the before-and-after record. A class with
    /// settable properties rather than a record: the row comes back through Dapper, which needs a
    /// constructor it can fill, and genre_id arrives as a smallint.
    /// </summary>
    private sealed class ListingBefore
    {
        public string? Title { get; set; }
        public string? AuthorText { get; set; }
        public string? Isbn13 { get; set; }
        public string? Language { get; set; }
        public int? GenreId { get; set; }
        public int? GovernorateId { get; set; }
        public int? DistrictId { get; set; }
        public string? ListingType { get; set; }
        public decimal? PriceEgp { get; set; }
        public string? Condition { get; set; }
        public string? Description { get; set; }
        public int? Quantity { get; set; }
        public string? Publisher { get; set; }
        public string? CoverUrl { get; set; }
        public string? Edition { get; set; }
        public int? PageCount { get; set; }
        public int? PublicationYear { get; set; }
        public string? WhatsappNumber { get; set; }
        public string? FacebookUrl { get; set; }
    }

    /// <summary>
    /// The edit form's listing as the query returns it. A plain class with settable properties,
    /// built into <see cref="AdminListingDetail"/> by hand: the record carries the photos too, which
    /// no single row has, and Dapper cannot construct a record whose parameters the result does not
    /// carry.
    /// </summary>
    private sealed class ListingDetailRow
    {
        public Guid Id { get; set; }
        public Guid SellerId { get; set; }
        public string Title { get; set; } = "";
        public string Status { get; set; } = "";
        public string? AuthorText { get; set; }
        public string? Isbn13 { get; set; }
        public string Language { get; set; } = "ar";
        public int GenreId { get; set; }
        public int GovernorateId { get; set; }
        public int DistrictId { get; set; }
        public string ListingType { get; set; } = "";
        public string Condition { get; set; } = "";
        public string? Description { get; set; }
        public decimal? PriceEgp { get; set; }
        public int Quantity { get; set; }
        public string? Publisher { get; set; }
        public string? CoverUrl { get; set; }
        public string? Edition { get; set; }
        public int? PageCount { get; set; }
        public int? PublicationYear { get; set; }
        public string? WhatsappNumber { get; set; }
        public string? FacebookUrl { get; set; }
    }

    /// <summary>One account, read inside a transaction with its row locked.</summary>
    private sealed record TargetUser(string Type, string AccountStatus, DateTimeOffset? DeletedAt);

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

    public async Task<Guid?> ReportListingIdAsync(Guid reportId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<Guid?>(
            "select listing_id from moderation.listing_reports where id = @reportId", new { reportId });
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

    public async Task<UserWriteOutcome> SetUserStatusAsync(Guid userId, Guid adminId, string actionType,
        string status, string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();
        await TakeAccountWriteLockAsync(db, tx);

        try
        {
            // Banned and deleted accounts are refused here rather than silently updated: the console
            // reads a target before acting, and a stale panel should not be able to re-ban a deleted
            // account or take the last administrator out of the site.
            var target = await db.QuerySingleOrDefaultAsync<TargetUser?>("""
                select account_type as Type, account_status as AccountStatus, deleted_at as DeletedAt
                  from auth.users where id = @userId for update
                """, new { userId }, tx);

            if (target is null) return UserWriteOutcome.NotFound;
            if (target.DeletedAt is not null) return UserWriteOutcome.NotActive;
            if (userId == adminId) return UserWriteOutcome.Self;

            // The site must not be able to lock itself out of moderation: an administrator who is
            // the last active one cannot be suspended or banned, by anyone.
            if (target.Type == "ADMIN" && status != "ACTIVE" && await ActiveAdminsLockedAsync(db, tx) <= 1)
                return UserWriteOutcome.LastAdmin;

            var affected = await db.ExecuteAsync(
                "update auth.users set account_status = @status where id = @userId", new { status, userId }, tx);

            if (affected == 0) return UserWriteOutcome.NotFound;

            await db.ExecuteAsync("""
                insert into moderation.actions (target_user_id, admin_id, action_type, reason)
                values (@userId, @adminId, @actionType, @reason)
                """, new { userId, adminId, actionType, reason }, tx);

            tx.Commit();
            return UserWriteOutcome.Done;
        }
        catch (PostgresException ex) when (ex.SqlState is PostgresErrorCodes.DeadlockDetected
                                               or PostgresErrorCodes.SerializationFailure)
        {
            // Two console actions crossed and the database refused to pick a winner. That is a
            // refusal the console can show, not an internal error.
            return UserWriteOutcome.Busy;
        }
    }

    /// <summary>
    /// One lock order for every write that changes an account's role, its status or its existence.
    ///
    /// The checks below need a count of administrators that is still true when the write lands, and
    /// two administrators acting on each other used to lock their target rows in opposite order and
    /// deadlock - Postgres killed one transaction and the console answered 500. This is a single
    /// transaction-scoped advisory lock taken before anything else in every one of those writes, so
    /// they queue instead of crossing. It is released when the transaction ends, whether it commits
    /// or rolls back. Console volume is hand-driven, so the wait is nothing.
    /// </summary>
    private static Task TakeAccountWriteLockAsync(IDbConnection db, IDbTransaction tx) =>
        db.ExecuteAsync("select pg_advisory_xact_lock(hashtext('admin-account-writes'))", transaction: tx);

    /// <summary>
    /// Every active administrator row, locked, so a decision taken from the count cannot be taken
    /// twice at the same moment by two administrators. Called inside the account-write lock, so the
    /// count and the write it justifies are one decision.
    /// </summary>
    private static async Task<int> ActiveAdminsLockedAsync(IDbConnection db, IDbTransaction tx)
    {
        var ids = await db.QueryAsync<Guid>("""
            select id from auth.users
             where account_type = 'ADMIN' and deleted_at is null and account_status = 'ACTIVE'
             for update
            """, transaction: tx);
        return ids.Count();
    }

    public async Task<UserWriteOutcome> SetUserRoleAsync(Guid userId, Guid adminId, string role, string reason,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();
        await TakeAccountWriteLockAsync(db, tx);

        try
        {
            var target = await db.QuerySingleOrDefaultAsync<TargetUser?>("""
                select account_type as Type, account_status as AccountStatus, deleted_at as DeletedAt
                  from auth.users where id = @userId for update
                """, new { userId }, tx);

            if (target is null) return UserWriteOutcome.NotFound;
            if (target.DeletedAt is not null || target.AccountStatus != "ACTIVE")
                return UserWriteOutcome.NotActive;

            // An administrator does not change their own role. Demoting yourself is a lockout with
            // one click, and granting yourself a role you already have is noise in the record.
            if (userId == adminId) return UserWriteOutcome.Self;

            var granting = role == "ADMIN";
            if (!granting && target.Type == "ADMIN" && await ActiveAdminsLockedAsync(db, tx) <= 1)
                return UserWriteOutcome.LastAdmin;

            var affected = await db.ExecuteAsync("""
                update auth.users set account_type = @role, updated_at = now() where id = @userId
                """, new { role, userId }, tx);

            if (affected == 0) return UserWriteOutcome.NotFound;

            await db.ExecuteAsync("""
                insert into moderation.actions (target_user_id, admin_id, action_type, reason)
                values (@userId, @adminId, @actionType, @reason)
                """, new { userId, adminId, actionType = granting ? "GRANT_ADMIN" : "REVOKE_ADMIN", reason }, tx);

            tx.Commit();
            return UserWriteOutcome.Done;
        }
        catch (PostgresException ex) when (ex.SqlState is PostgresErrorCodes.DeadlockDetected
                                               or PostgresErrorCodes.SerializationFailure)
        {
            return UserWriteOutcome.Busy;
        }
    }

    public async Task<UserWriteOutcome> DeleteUserAsync(Guid userId, Guid adminId, string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();
        await TakeAccountWriteLockAsync(db, tx);

        try
        {
            var target = await db.QuerySingleOrDefaultAsync<TargetUser?>("""
                select account_type as Type, account_status as AccountStatus, deleted_at as DeletedAt
                  from auth.users where id = @userId for update
                """, new { userId }, tx);

            if (target is null) return UserWriteOutcome.NotFound;
            if (target.DeletedAt is not null) return UserWriteOutcome.NotActive;
            if (userId == adminId) return UserWriteOutcome.Self;

            // Deleting the last active administrator closes the console for good, exactly as
            // demoting them would. The check is here as well as in the role path because this is
            // the button that already existed.
            if (target.Type == "ADMIN" && await ActiveAdminsLockedAsync(db, tx) <= 1)
                return UserWriteOutcome.LastAdmin;

            // Banned as well as stamped, so any session that is already open stops working at once:
            // the session handler refuses a banned account and the account is filtered out of every
            // read.
            var affected = await db.ExecuteAsync("""
                update auth.users
                   set deleted_at = now(), account_status = 'BANNED', updated_at = now()
                 where id = @userId and deleted_at is null
                """, new { userId }, tx);

            if (affected == 0) return UserWriteOutcome.NotFound;

            await db.ExecuteAsync("""
                insert into moderation.actions (target_user_id, admin_id, action_type, reason)
                values (@userId, @adminId, 'DELETE_USER', @reason)
                """, new { userId, adminId, reason }, tx);

            tx.Commit();
            return UserWriteOutcome.Done;
        }
        catch (PostgresException ex) when (ex.SqlState is PostgresErrorCodes.DeadlockDetected
                                               or PostgresErrorCodes.SerializationFailure)
        {
            return UserWriteOutcome.Busy;
        }
    }

    public async Task<bool> DeleteListingAsync(Guid listingId, Guid adminId, string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // A stamp, not a delete: every read filters it out, and clearing the column puts it back.
        var affected = await db.ExecuteAsync("""
            update catalog.listings
               set deleted_at = now(), updated_at = now()
             where id = @listingId and deleted_at is null
            """, new { listingId }, tx);

        if (affected == 0) return false;

        await db.ExecuteAsync("""
            insert into moderation.actions (listing_id, admin_id, action_type, reason)
            values (@listingId, @adminId, 'DELETE_LISTING', @reason)
            """, new { listingId, adminId, reason }, tx);

        tx.Commit();
        return true;
    }

    public async Task<bool> EditListingAsync(Guid listingId, Guid adminId, AdminListingEdit edit, string reason,
        CancellationToken ct)
    {
        var cleared = (edit.Clear ?? Array.Empty<string>()).ToHashSet(StringComparer.OrdinalIgnoreCase);

        // Every field a seller can set, in one table: the column it lives in, the value the admin
        // sent (null when they did not touch it), whether the column may be emptied, and how to read
        // the old value for the audit. One list, so a field cannot be writable but unaudited.
        var fields = new (string Name, string Column, object? Value, bool Nullable, Func<ListingBefore, object?> Read)[]
        {
            ("title", "title", edit.Title, false, b => b.Title),
            ("authorText", "author_text", edit.AuthorText, true, b => b.AuthorText),
            ("isbn13", "isbn_13", edit.Isbn13, true, b => b.Isbn13),
            ("language", "language", edit.Language, false, b => b.Language),
            ("genreId", "genre_id", edit.GenreId, false, b => b.GenreId),
            ("governorateId", "governorate_id", edit.GovernorateId, false, b => b.GovernorateId),
            ("districtId", "district_id", edit.DistrictId, false, b => b.DistrictId),
            ("listingType", "listing_type", edit.ListingType, false, b => b.ListingType),
            ("condition", "condition", edit.Condition, false, b => b.Condition),
            ("description", "description", edit.Description, true, b => b.Description),
            ("priceEgp", "price_egp", edit.PriceEgp, true, b => b.PriceEgp),
            ("quantity", "quantity", edit.Quantity, false, b => b.Quantity),
            ("publisher", "publisher", edit.Publisher, true, b => b.Publisher),
            ("coverUrl", "cover_url", edit.CoverUrl, true, b => b.CoverUrl),
            ("edition", "edition", edit.Edition, true, b => b.Edition),
            ("pageCount", "page_count", edit.PageCount, true, b => b.PageCount),
            ("publicationYear", "publication_year", edit.PublicationYear, true, b => b.PublicationYear),
            ("whatsappNumber", "whatsapp_number", edit.WhatsappNumber, true, b => b.WhatsappNumber),
            ("facebookUrl", "facebook_url", edit.FacebookUrl, true, b => b.FacebookUrl)
        };

        var sets = new List<string>();
        var parameters = new DynamicParameters();
        parameters.Add("listingId", listingId);

        foreach (var field in fields)
        {
            if (field.Value is not null)
            {
                sets.Add($"{field.Column} = @{field.Name}");
                parameters.Add(field.Name, field.Value);
            }
            else if (field.Nullable && cleared.Contains(field.Name))
            {
                sets.Add($"{field.Column} = null");
            }
        }

        if (sets.Count == 0) return false;

        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // The row as it stands, read under the same transaction that overwrites it: the audit is
        // the old value beside the new one, and an old value read outside the write could be stale.
        var before = await db.QuerySingleOrDefaultAsync<ListingBefore>("""
            select title, author_text as AuthorText, isbn_13 as Isbn13, language,
                   genre_id::int as GenreId, governorate_id::int as GovernorateId, district_id::int as DistrictId,
                   listing_type as ListingType, condition, description, price_egp as PriceEgp,
                   quantity, publisher, cover_url as CoverUrl, edition, page_count as PageCount,
                   publication_year::int as PublicationYear, whatsapp_number as WhatsappNumber,
                   facebook_url as FacebookUrl
              from catalog.listings
             where id = @listingId and deleted_at is null
             for update
            """, new { listingId }, tx);

        if (before is null) return false;

        var affected = await db.ExecuteAsync($"""
            update catalog.listings
               set {string.Join(", ", sets)}, updated_at = now()
             where id = @listingId and deleted_at is null
            """, parameters, tx);

        if (affected == 0) return false;

        // What changed, field by field, from the old value to the new one. Only the fields the admin
        // actually sent, which is the same list the reason names.
        var details = new Dictionary<string, object?>();
        foreach (var field in fields)
        {
            var touched = field.Value is not null || (field.Nullable && cleared.Contains(field.Name));
            if (!touched) continue;

            var from = field.Read(before);
            if (!Equals(from, field.Value)) details[field.Name] = new { from, to = field.Value };
        }

        await db.ExecuteAsync("""
            insert into moderation.actions (listing_id, admin_id, action_type, reason, details)
            values (@listingId, @adminId, 'EDIT_LISTING', @reason, @details::jsonb)
            """, new
        {
            listingId,
            adminId,
            reason,
            details = System.Text.Json.JsonSerializer.Serialize(details)
        }, tx);

        tx.Commit();
        return true;
    }

    public async Task<AdminListingDetail?> GetListingForEditAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // Every column is cast to the type the record declares: without the casts Dapper reads the
        // enum types and smallints as their own types and finds no constructor.
        var row = await db.QuerySingleOrDefaultAsync<ListingDetailRow>("""
            select l.id, l.seller_id as SellerId, l.title, l.status::text as Status,
                   l.author_text as AuthorText, l.isbn_13 as Isbn13, l.language, l.genre_id::int as GenreId,
                   l.governorate_id::int as GovernorateId, l.district_id::int as DistrictId,
                   l.listing_type::text as ListingType, l.condition::text as Condition,
                   l.description, l.price_egp as PriceEgp, l.quantity, l.publisher,
                   l.cover_url as CoverUrl, l.edition, l.page_count as PageCount,
                   l.publication_year::int as PublicationYear, l.whatsapp_number as WhatsappNumber,
                   l.facebook_url as FacebookUrl
              from catalog.listings l
             where l.id = @listingId and l.deleted_at is null
            """, new { listingId });

        if (row is null) return null;

        var photos = await db.QueryAsync<AdminListingPhoto>("""
            select id, image_url as ImageUrl, sort_order as SortOrder
              from catalog.listing_photos
             where listing_id = @listingId
             order by sort_order, id
            """, new { listingId });

        return new AdminListingDetail(row.Id, row.SellerId, row.Title, row.Status, row.AuthorText, row.Isbn13,
            row.Language, (short)row.GenreId, (short)row.GovernorateId, (short)row.DistrictId,
            row.ListingType, row.Condition,
            row.Description, row.PriceEgp, row.Quantity, row.Publisher, row.CoverUrl, row.Edition, row.PageCount,
            row.PublicationYear is { } year ? (short)year : null, row.WhatsappNumber, row.FacebookUrl,
            photos.ToList());
    }

    public async Task RecordListingActionAsync(Guid listingId, Guid adminId, string actionType, string reason,
        object? details, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into moderation.actions (listing_id, admin_id, action_type, reason, details)
            values (@listingId, @adminId, @actionType, @reason, @details::jsonb)
            """, new
        {
            listingId,
            adminId,
            actionType,
            reason,
            details = details is null ? null : System.Text.Json.JsonSerializer.Serialize(details)
        });
    }

    public async Task<IReadOnlyList<AdminUserSummary>> SearchUsersAsync(string? query, int limit,
        int offset, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var like = string.IsNullOrWhiteSpace(query) ? null : $"%{query.Trim()}%";

        var rows = await db.QueryAsync<AdminUserSummary>("""
            select u.id, u.full_name as FullName, u.email, u.account_type as AccountType,
                   u.account_status as AccountStatus, u.created_at as CreatedAt,
                   (select count(*) from catalog.listings l
                     where l.seller_id = u.id and l.deleted_at is null)::int as ListingCount
              from auth.users u
             where u.deleted_at is null
               and (@like::text is null or u.full_name ilike @like or u.email ilike @like)
             order by u.created_at desc
             limit @limit offset @offset
            """, new { like, limit, offset = Math.Max(0, offset) });
        return rows.ToList();
    }

    public async Task<AdminUserDetail?> GetUserAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        var user = await db.QuerySingleOrDefaultAsync<AdminUserSummary>("""
            select u.id, u.full_name as FullName, u.email, u.account_type as AccountType,
                   u.account_status as AccountStatus, u.created_at as CreatedAt,
                   (select count(*) from catalog.listings l
                     where l.seller_id = u.id and l.deleted_at is null)::int as ListingCount
              from auth.users u
             where u.id = @userId and u.deleted_at is null
            """, new { userId });

        if (user is null) return null;

        // Every column is cast to the type the record declares. Without the casts Dapper sees the
        // reader's own types - smallint for genre_id, a null for an exchange-only price, the enum
        // type for status and condition - and cannot find a constructor, which is what made this
        // endpoint answer 500 and the person panel never open.
        var listings = await db.QueryAsync<AdminListingSummary>("""
            select l.id,
                   l.title,
                   l.status::text as Status,
                   coalesce(l.price_egp, 0) as PriceEgp,
                   l.created_at as CreatedAt,
                   (l.deleted_at is not null) as Deleted,
                   l.author_text as AuthorText,
                   l.genre_id::int as GenreId,
                   l.condition::text as Condition,
                   l.description
              from catalog.listings l
             where l.seller_id = @userId
             order by l.created_at desc
             limit 200
            """, new { userId });

        return new AdminUserDetail(user, listings.ToList());
    }

    public async Task<AdminStats> GetStatsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // One row, one query, every number a count of its own - no card here is decoration.
        return await db.QuerySingleAsync<AdminStats>("""
            select
              (select count(*) from auth.users where deleted_at is null)::int as Users,
              (select count(*) from catalog.listings where deleted_at is null)::int as Listings,
              (select count(*) from catalog.listings where deleted_at is null and status = 'ACTIVE')::int as ActiveListings,
              (select count(*) from catalog.listings where deleted_at is null and status = 'HIDDEN_UNDER_REVIEW')::int as HiddenListings,
              (select count(*) from catalog.listings where deleted_at is null and status = 'SOLD')::int as SoldListings,
              (select count(*) from catalog.listings where deleted_at is null and status = 'DRAFT')::int as DraftListings,
              (select count(*) from catalog.listings where deleted_at is null and status = 'EXPIRED')::int as ExpiredListings,
              (select count(*) from catalog.listings where deleted_at is not null)::int as DeletedListings,
              (select count(*) from chat.conversations)::int as Conversations,
              (select count(*) from chat.messages)::int as Messages,
              (select count(*) from moderation.listing_reports where status = 'OPEN')::int as OpenReports,
              (select count(*) from auth.users where deleted_at is null and created_at > now() - interval '7 days')::int as NewUsers7d,
              (select count(*) from catalog.listings where deleted_at is null and created_at > now() - interval '7 days')::int as NewListings7d,
              (select count(*) from chat.messages where created_at > now() - interval '7 days')::int as NewMessages7d,
              (select count(*) from moderation.listing_reports where created_at > now() - interval '7 days')::int as NewReports7d
            """);
    }
}
