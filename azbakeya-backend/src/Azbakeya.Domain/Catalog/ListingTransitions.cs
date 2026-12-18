namespace Azbakeya.Domain.Catalog;

/// <summary>
/// Which status changes a seller may make. Moderation-only moves (into HIDDEN_UNDER_REVIEW and
/// back out of it) are deliberately absent: those belong to the moderation module, not the seller.
/// </summary>
public static class ListingTransitions
{
    private static readonly Dictionary<ListingStatus, ListingStatus[]> Allowed = new()
    {
        [ListingStatus.DRAFT] = new[] { ListingStatus.ACTIVE, ListingStatus.EXPIRED },
        [ListingStatus.ACTIVE] = new[]
        {
            ListingStatus.RESERVED, ListingStatus.SOLD, ListingStatus.EXCHANGED, ListingStatus.EXPIRED
        },
        [ListingStatus.RESERVED] = new[]
        {
            ListingStatus.ACTIVE, ListingStatus.SOLD, ListingStatus.EXCHANGED, ListingStatus.EXPIRED
        },
        [ListingStatus.EXPIRED] = new[] { ListingStatus.ACTIVE },
        [ListingStatus.SOLD] = Array.Empty<ListingStatus>(),
        [ListingStatus.EXCHANGED] = Array.Empty<ListingStatus>(),
        [ListingStatus.HIDDEN_UNDER_REVIEW] = Array.Empty<ListingStatus>()
    };

    public static bool IsAllowed(ListingStatus from, ListingStatus to) =>
        Allowed.TryGetValue(from, out var targets) && targets.Contains(to);

    /// <summary>Statuses a seller may set through the API at all.</summary>
    public static bool IsSellerAssignable(ListingStatus status) => status != ListingStatus.HIDDEN_UNDER_REVIEW;

    /// <summary>A listing is closed once the item has left the seller.</summary>
    public static bool IsClosed(ListingStatus status) =>
        status is ListingStatus.SOLD or ListingStatus.EXCHANGED;
}
