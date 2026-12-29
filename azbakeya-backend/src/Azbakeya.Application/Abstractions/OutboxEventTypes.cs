namespace Azbakeya.Application.Abstractions;

/// <summary>
/// The event names written into core.outbox_events that more than one project has to agree on.
///
/// A name here is a promise between whoever writes the event and whoever delivers it: the API
/// writes it inside the request that caused it, and the worker is the only thing that acts on it.
/// A typo on either side would leave the event PENDING forever, which is why the two sides share
/// one constant rather than two strings.
/// </summary>
public static class OutboxEventTypes
{
    /// <summary>One book went live. Delivered to the shop's followers by the worker.</summary>
    public const string ListingPublished = "listing.published";

    /// <summary>A sheet went in and its books went live at once. One notice, with the count.</summary>
    public const string ListingsImported = "listings.imported";
}
