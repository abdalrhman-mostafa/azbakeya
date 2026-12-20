namespace Azbakeya.Application.Abstractions;

public sealed record ListingReport(
    Guid Id, Guid ListingId, string ListingTitle, Guid ReporterId, string Reason, string? Details,
    string Status, DateTimeOffset CreatedAt, string ListingStatus);

public interface IModerationRepository
{
    Task<(bool Created, ListingReport? Report)> CreateReportAsync(Guid listingId, Guid reporterId, string reason,
        string? details, CancellationToken ct);
    Task<IReadOnlyList<ListingReport>> ListReportsAsync(string? status, int limit, CancellationToken ct);
    Task<ListingReport?> GetReportAsync(Guid id, CancellationToken ct);
    Task<bool> ReviewReportAsync(Guid reportId, Guid adminId, bool valid, string reason, CancellationToken ct);
    Task<bool> SetListingStatusAsync(Guid listingId, Guid adminId, Guid? reportId, string actionType, string reason,
        bool hide, CancellationToken ct);
    Task<bool> SetUserStatusAsync(Guid userId, Guid adminId, string actionType, string status, string reason,
        CancellationToken ct);
}
