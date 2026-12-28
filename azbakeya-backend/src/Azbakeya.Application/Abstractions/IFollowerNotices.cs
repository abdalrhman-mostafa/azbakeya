namespace Azbakeya.Application.Abstractions;

/// <summary>
/// The one notice a shop can send without doing anything to a person: "something new is on the
/// shelf". It goes to the readers who follow the shop, and only to them.
///
/// It is its own abstraction rather than a fifth method on <see cref="INotices"/>, because it is
/// the only notice that is neither mail nor about a book the recipient already touched: it is an
/// in-app row and a push, fanned out to a list, and it carries a switch of its own.
/// </summary>
public interface IFollowerNotices
{
    /// <summary>
    /// One book went live. A shop that lists a book by hand sends one of these, once.
    /// </summary>
    Task ListingPublishedAsync(Guid sellerId, Guid listingId, string title, CancellationToken ct);

    /// <summary>
    /// A sheet went in and <paramref name="count"/> books went live at once. The followers get one
    /// notice that says how many, not one per row: forty-five pushes for one import is a reason to
    /// turn the switch off, and a reader who turns it off never hears about the next book either.
    /// </summary>
    Task ListingsImportedAsync(Guid sellerId, int count, CancellationToken ct);
}
