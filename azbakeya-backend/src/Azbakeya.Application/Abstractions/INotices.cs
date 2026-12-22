using Azbakeya.Domain.Catalog;

namespace Azbakeya.Application.Abstractions;

/// <summary>
/// The notices the site sends about a listing. A module asks for this rather than for the mail
/// machinery, so a notice can never take the action that triggered it down with it.
/// </summary>
public interface INotices
{
    Task PublishedAsync(Listing listing, CancellationToken ct);
    Task RemovedAsync(Listing listing, CancellationToken ct);
    Task ReportReceiptAsync(Guid reporterId, Listing listing, Guid reportId, CancellationToken ct);
    Task NewMessageAsync(Guid recipientId, Guid messageId, string listingTitle, CancellationToken ct);
}
