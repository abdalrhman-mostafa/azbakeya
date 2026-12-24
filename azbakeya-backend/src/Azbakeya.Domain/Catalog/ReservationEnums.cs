namespace Azbakeya.Domain.Catalog;

/// <summary>
/// A buyer's hold on one listing. PENDING is the only live state; the other five are terminal and
/// the rows are kept, so the history of a book is readable after the hold is over.
/// </summary>
public enum ReservationStatus
{
    PENDING,
    CONFIRMED,
    RELEASED,
    CANCELLED,
    EXPIRED,
    SOLD_ELSEWHERE
}

/// <summary>
/// Why a listing is off the shelf. Three different things set RESERVED and they end differently:
/// only a buyer's reservation lapses on a timer, so a sweep that cannot name the hold must not end
/// it.
/// </summary>
public enum HoldKind
{
    /// <summary>A live reservation row: expires on its own.</summary>
    RESERVATION,

    /// <summary>An accepted exchange proposal: ends when the swap completes or is cancelled.</summary>
    EXCHANGE,

    /// <summary>The seller's own "Mark reserved": no row, no expiry, ends when the seller says so.</summary>
    SELLER
}

/// <summary>
/// The two numbers the feature is built on, in one place: how long a hold lasts, and how many an
/// account may keep at once. The site prints the second one before the click and the server refuses
/// on the same number.
/// </summary>
public static class ReservationRules
{
    /// <summary>Twelve hours. Decided, with no extension in v1.</summary>
    public static readonly TimeSpan HoldFor = TimeSpan.FromHours(12);

    /// <summary>Two live holds per account, so a hold cannot be used to block other buyers.</summary>
    public const int MaxLivePerBuyer = 2;
}
