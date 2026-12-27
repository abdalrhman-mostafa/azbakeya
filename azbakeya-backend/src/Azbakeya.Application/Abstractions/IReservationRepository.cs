using Azbakeya.Domain.Catalog;

namespace Azbakeya.Application.Abstractions;

/// <summary>One hold, as the book page and the seller's panel need to read it.</summary>
public sealed record LiveHold(HoldKind Kind, Guid? BuyerId, string? BuyerName, DateTimeOffset? ExpiresAt);

/// <summary>One reservation row. The same shape the API answers with.</summary>
public sealed record ReservationRecord(
    Guid Id, Guid ListingId, Guid BuyerId, Guid SellerId, string Status,
    DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, DateTimeOffset? EndedAt);

public enum ReserveOutcome
{
    Reserved,
    NotFound,
    OwnListing,
    NotAvailable,
    NotSingleCopy,
    CapReached,

    /// <summary>Another buyer took it between the read and the insert; the unique index decided.</summary>
    AlreadyHeld
}

public enum ReservationExit
{
    Done,
    NotFound,
    NotSeller,
    NoLiveHold
}

public interface IReservationRepository
{
    /// <summary>
    /// The live hold on a listing, whichever of the three kinds it is. Null when the listing is not
    /// held. Read by the book page so a reserved book says who holds it, and by the sweep so it
    /// never ends a hold it cannot name.
    /// </summary>
    Task<LiveHold?> GetLiveHoldAsync(Guid listingId, CancellationToken ct);

    /// <summary>
    /// The live holds on a page of listings, in one read. The seller's dashboard asks for its own
    /// rows this way, so a held row can say who is holding it and how long is left.
    /// </summary>
    Task<IReadOnlyDictionary<Guid, LiveHold>> GetLiveHoldsAsync(IReadOnlyList<Guid> listingIds,
        CancellationToken ct);

    /// <summary>A buyer's live holds, newest first. The cap and the "2 of 2" line read this.</summary>
    Task<IReadOnlyList<ReservationRecord>> ListLiveForBuyerAsync(Guid buyerId, CancellationToken ct);

    /// <summary>
    /// Every live hold this person is part of, with the book and the other person named: the ones they
    /// are holding as a buyer, and the ones somebody is holding on their own books. Two lists, because
    /// the two sides are answered by different actions - a buyer lets go, a seller confirms or releases.
    /// </summary>
    Task<(IReadOnlyList<ReservationOnBook> Held, IReadOnlyList<ReservationOnBook> Waiting)>
        ListForPersonAsync(Guid userId, CancellationToken ct);

    /// <summary>How many holds are sitting on this person's books unanswered. The menu's number.</summary>
    Task<int> CountWaitingAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// Holds the listing for this buyer for twelve hours: locks the listing, counts the buyer's live
    /// holds inside the same transaction, inserts the row, moves the listing to RESERVED and tells
    /// the seller, all or nothing.
    /// </summary>
    Task<(ReserveOutcome Outcome, ReservationRecord? Reservation)> ReserveAsync(
        Guid listingId, Guid buyerId, CancellationToken ct);

    /// <summary>The holder lets go of their own hold.</summary>
    Task<ReservationExit> CancelAsync(Guid listingId, Guid buyerId, CancellationToken ct);

    /// <summary>The seller confirms the sale to the holder: listing SOLD, reservation CONFIRMED.</summary>
    Task<ReservationExit> ConfirmAsync(Guid listingId, Guid sellerId, CancellationToken ct);

    /// <summary>The seller lets the hold go: listing back to ACTIVE, reservation RELEASED.</summary>
    Task<ReservationExit> ReleaseAsync(Guid listingId, Guid sellerId, CancellationToken ct);

    /// <summary>
    /// The seller moves a held listing somewhere else (sold elsewhere, removed, exchanged). The live
    /// reservation ends with it, in the same transaction, under the status the move deserves.
    /// </summary>
    Task<bool> CloseForSellerStatusAsync(Guid listingId, Guid sellerId, ListingStatus target, CancellationToken ct);

    /// <summary>Ends the live hold when a moderator hides the listing or takes it down.</summary>
    Task<bool> CloseForModerationAsync(Guid listingId, CancellationToken ct);

    /// <summary>One pass of the sweep: every PENDING row whose twelve hours are up.</summary>
    Task<int> ExpireDueAsync(CancellationToken ct);
}

/// <summary>
/// One live hold as the reservations page shows it: the book, the other person, and the two times.
/// The same shape serves both sides; which side it is comes from the list it arrived in.
/// </summary>
public sealed record ReservationOnBook(
    Guid ListingId, string ListingTitle, string CounterpartName,
    DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt);
