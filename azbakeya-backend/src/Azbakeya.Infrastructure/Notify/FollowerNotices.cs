using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Azbakeya.Infrastructure.Notify;

/// <summary>
/// Tells a shop's followers that something new is on the shelf.
///
/// Three rules decide everything here. Only a reader who follows the shop is told, and only while
/// their new-book switch is on: the follow is what asked for it, and the switch is what stops it.
/// The recipient list is filtered in one query rather than per reader, because a shop with a
/// thousand followers should cost one read and one insert, not a thousand of each. And a notice
/// never fails the action that caused it: the book is already on the shelf, and this is the
/// courtesy that follows it.
///
/// The in-app row and the push are the same sentence in both languages. The row honours the in-app
/// switch like every other row, and the push honours the push switch like every other push.
/// </summary>
public sealed class FollowerNotices : IFollowerNotices
{
    /// <summary>One book went live.</summary>
    public const string NewListing = "NEW_LISTING";

    /// <summary>A batch went live at once, and the followers are told once.</summary>
    public const string NewListings = "NEW_LISTINGS";

    private readonly IBookstoreRepository _stores;
    private readonly IDbConnectionFactory _factory;
    private readonly INotificationWriter _notifications;
    private readonly IPushNotifier _push;
    private readonly ILogger<FollowerNotices> _logger;

    public FollowerNotices(IBookstoreRepository stores, IDbConnectionFactory factory,
        INotificationWriter notifications, IPushNotifier push, ILogger<FollowerNotices>? logger = null)
    {
        _stores = stores;
        _factory = factory;
        _notifications = notifications;
        _push = push;
        _logger = logger ?? NullLogger<FollowerNotices>.Instance;
    }

    public async Task ListingPublishedAsync(Guid sellerId, Guid listingId, string title, CancellationToken ct)
    {
        try
        {
            var shop = await _stores.GetProfileAsync(sellerId, ct);
            // Only a shop can be followed: an individual seller's follows table has no row for
            // them, and there is nothing to read.
            if (shop is null) return;

            var followers = await _stores.ListNewBookFollowersAsync(sellerId, ct);
            if (followers.Count == 0) return;

            var name = shop.StoreName.Trim();
            var book = string.IsNullOrWhiteSpace(title) ? "…" : title.Trim();

            var titleEn = $"New book from {name}";
            var titleAr = $"كتاب جديد من {name}";
            var bodyEn = $"“{book}” is now on {name}.";
            var bodyAr = $"«{book}» نزل في {name}.";

            await WriteAsync(followers, new NotificationMessage(
                Guid.Empty, NewListing, titleEn, titleAr, bodyEn, bodyAr, "listing", listingId), ct);

            await PushAsync(followers, titleEn, titleAr, bodyEn, bodyAr, $"/books/{listingId}",
                $"listing-{listingId}", ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex,
                "The new-book notice for listing {ListingId} was not sent to the shop's followers.", listingId);
        }
    }

    public async Task ListingsImportedAsync(Guid sellerId, int count, CancellationToken ct)
    {
        if (count < 1) return;

        try
        {
            var shop = await _stores.GetProfileAsync(sellerId, ct);
            if (shop is null) return;

            var followers = await _stores.ListNewBookFollowersAsync(sellerId, ct);
            if (followers.Count == 0) return;

            var name = shop.StoreName.Trim();

            // One notice for the batch. The reader opens the shop and sees all of them, which is
            // what the import actually was: one shelf arriving, not forty-five separate events.
            var titleEn = $"New books from {name}";
            var titleAr = $"كتب جديدة من {name}";
            var bodyEn = count == 1
                ? $"1 new book is now on {name}."
                : $"{count} new books are now on {name}.";
            var bodyAr = count == 1
                ? $"نزل كتاب جديد في {name}."
                : $"نزل {count} كتاب جديد في {name}.";

            // The notice is about the shop, not a book: the reader opens the shop and sees the
            // shelf. The short address is the shop's own, and the id route answers for a shop that
            // has not taken one.
            var path = string.IsNullOrWhiteSpace(shop.Slug) ? $"/sellers/{sellerId}" : $"/s/{shop.Slug}";

            await WriteAsync(followers, new NotificationMessage(
                Guid.Empty, NewListings, titleEn, titleAr, bodyEn, bodyAr, "bookstore", sellerId), ct);

            await PushAsync(followers, titleEn, titleAr, bodyEn, bodyAr, path, $"import-{sellerId}", ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex,
                "The new-books notice for {Count} imported listings was not sent to the shop's followers.", count);
        }
    }

    /// <summary>
    /// One row per follower, in one connection. The message is written with no recipient and copied
    /// once per reader: everything but <see cref="NotificationMessage.RecipientId"/> is the same for
    /// all of them.
    /// </summary>
    private async Task WriteAsync(IReadOnlyList<Guid> followers, NotificationMessage message,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // Refresh, not insert: the same book announced twice - a retried delivery, a worker that
        // ran the event again by hand - lands on the row the reader already has rather than beside
        // it. The in-app switch is honoured inside the writer, as it is for every notice.
        foreach (var follower in followers)
        {
            await _notifications.WriteOrRefreshAsync(db, null, message with { RecipientId = follower }, ct);
        }
    }

    private async Task PushAsync(IReadOnlyList<Guid> followers, string titleEn, string titleAr, string bodyEn,
        string bodyAr, string path, string tag, CancellationToken ct)
    {
        foreach (var follower in followers)
        {
            await _push.NotifyAsync(new PushNotice(follower, titleEn, titleAr, bodyEn, bodyAr, path, tag), ct);
        }
    }
}
