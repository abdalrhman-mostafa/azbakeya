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
    Task NewMessageAsync(Guid recipientId, Guid messageId, string? listingTitle, CancellationToken ct);

    /// <summary>
    /// A buyer is holding the seller's book. It is the one reservation mail that needs an action,
    /// so it is the one that is sent: confirm the sale, or release the hold.
    /// </summary>
    Task ReservationReceivedAsync(Guid reservationId, Guid sellerId, Guid listingId, string listingTitle,
        DateTimeOffset expiresAt, CancellationToken ct);

    /// <summary>
    /// The seller sold the book to someone else while a buyer was holding it. This is the wasted
    /// trip, caught: the buyer is told at once, before they leave.
    /// </summary>
    Task ReservationSoldElsewhereAsync(Guid reservationId, Guid buyerId, Guid listingId, string listingTitle,
        CancellationToken ct);

    /// <summary>
    /// A listing went live that a moderator should look at: no title, no photo, or both. Sent to
    /// every active administrator once per listing - the claim is the listing, so a listing that is
    /// published, edited and published again does not ask twice - and it never fails the publish.
    /// </summary>
    Task ListingNeedsLookAsync(Listing listing, IReadOnlyList<string> reasons, CancellationToken ct);
}
