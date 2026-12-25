namespace Azbakeya.Application.Abstractions;

public sealed record ListingReport(
    Guid Id, Guid ListingId, string ListingTitle, Guid ReporterId, string Reason, string? Details,
    string Status, DateTimeOffset CreatedAt, string ListingStatus);

/// <summary>One account as the console lists it: enough to recognise it and act on it.</summary>
public sealed record AdminUserSummary(
    Guid Id, string FullName, string? Email, string AccountType, string AccountStatus,
    DateTimeOffset CreatedAt, int ListingCount);

/// <summary>One listing as the console lists it under its owner.</summary>
public sealed record AdminListingSummary(
    Guid Id, string Title, string Status, decimal PriceEgp, DateTimeOffset CreatedAt, bool Deleted,
    string? AuthorText, int? GenreId, string? Condition, string? Description);

public sealed record AdminUserDetail(AdminUserSummary User, IReadOnlyList<AdminListingSummary> Listings);

/// <summary>The fields an administrator may change. A null field means "leave it as it is".</summary>
public sealed record AdminListingEdit(
    string? Title, string? AuthorText, decimal? PriceEgp, string? Condition, int? GenreId, string? Description);

/// <summary>Every number the console's dashboard shows, each one from its own count.</summary>
public sealed record AdminStats(
    int Users, int Listings, int ActiveListings, int HiddenListings, int SoldListings,
    int DraftListings, int ExpiredListings, int DeletedListings, int Conversations, int Messages,
    int OpenReports, int NewUsers7d, int NewListings7d, int NewMessages7d, int NewReports7d);

public interface IModerationRepository
{
    Task<(bool Created, ListingReport? Report)> CreateReportAsync(Guid listingId, Guid reporterId, string reason,
        string? details, CancellationToken ct);
    Task<IReadOnlyList<ListingReport>> ListReportsAsync(string? status, int limit, CancellationToken ct);
    Task<ListingReport?> GetReportAsync(Guid id, CancellationToken ct);
    Task<bool> ReviewReportAsync(Guid reportId, Guid adminId, bool valid, string reason, CancellationToken ct);

    /// <summary>The listing a report is about, so a review that hides it can end any hold on it.</summary>
    Task<Guid?> ReportListingIdAsync(Guid reportId, CancellationToken ct);
    Task<bool> SetListingStatusAsync(Guid listingId, Guid adminId, Guid? reportId, string actionType, string reason,
        bool hide, CancellationToken ct);
    /// <summary>
    /// Suspends or bans an account and records who did it. Refuses to take the last active
    /// administrator out of the site, and refuses a target that is already deleted.
    /// </summary>
    Task<UserWriteOutcome> SetUserStatusAsync(Guid userId, Guid adminId, string actionType, string status,
        string reason, CancellationToken ct);

    /// <summary>Takes a listing out of the site by stamping deleted_at, and records who did it.</summary>
    Task<bool> DeleteListingAsync(Guid listingId, Guid adminId, string reason, CancellationToken ct);

    /// <summary>
    /// The same for an account: stamped, banned so the sessions die, and recorded. Refuses to delete
    /// the last active administrator.
    /// </summary>
    Task<UserWriteOutcome> DeleteUserAsync(Guid userId, Guid adminId, string reason, CancellationToken ct);

    /// <summary>
    /// Grants or revokes the administrator role, records who did it and why, and refuses the two
    /// ways it goes wrong: an administrator changing their own role, and the last administrator
    /// losing theirs. Both checks and the write happen in one transaction with the administrator
    /// rows locked, so two administrators demoting each other at the same moment cannot both pass.
    /// </summary>
    Task<UserWriteOutcome> SetUserRoleAsync(Guid userId, Guid adminId, string role, string reason,
        CancellationToken ct);

    /// <summary>Applies only the fields that were given, and records the edit with what changed.</summary>
    Task<bool> EditListingAsync(Guid listingId, Guid adminId, AdminListingEdit edit, string reason,
        CancellationToken ct);

    Task<IReadOnlyList<AdminUserSummary>> SearchUsersAsync(string? query, int limit, int offset, CancellationToken ct);
    Task<AdminUserDetail?> GetUserAsync(Guid userId, CancellationToken ct);
    Task<AdminStats> GetStatsAsync(CancellationToken ct);
}
