using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Dapper;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace Azbakeya.Infrastructure.Database;

/// <summary>
/// The buyer's half of the marketplace: a hold on one copy, for twelve hours, with the seller told.
///
/// Three rules hold this together, and they are all in one place on purpose.
///
/// First, every move *into* RESERVED by a buyer creates a row here, and every move *out* of it ends
/// that row in the same transaction. A listing is never left RESERVED with a PENDING row pointing at
/// it, and a row is never left PENDING on a listing that has moved on.
///
/// Second, the cap is counted, not indexed: the buyer's own account row is locked for the length of
/// the transaction, so two taps at once cannot both read "one live hold" and both insert. The
/// partial unique index on (listing_id) where PENDING is the backstop for the other race, two
/// buyers on one book.
///
/// Third, the sweep only ever ends rows in this table. RESERVED also means "an accepted exchange is
/// holding it" and "the seller pressed Mark reserved", and neither of those may be put back on the
/// shelf by a timer. A hold this table cannot name is a hold it does not touch.
/// </summary>
public sealed class ReservationRepository : IReservationRepository
{
    private const string Columns = """
        id AS Id, listing_id AS ListingId, buyer_id AS BuyerId, seller_id AS SellerId,
        status AS Status, created_at AS CreatedAt, expires_at AS ExpiresAt, ended_at AS EndedAt
        """;

    /// <summary>
    /// An accepted exchange also holds a listing. This is the read that keeps the sweep from
    /// releasing a swap-held book: it is true for a listing the exchange flow has taken off the
    /// shelf, and it never expires on a timer.
    /// </summary>
    private const string AcceptedExchangeHolds = """
        exists (
            select 1
              from exchange.proposals p
             where p.status = 'ACCEPTED'
               and (p.target_listing_id = @listingId
                    or exists (select 1 from exchange.proposal_offered_items i
                                where i.proposal_id = p.id and i.offered_listing_id = @listingId))
        )
        """;

    private readonly IDbConnectionFactory _factory;
    private readonly INotificationWriter _notifications;
    private readonly INotices _notices;
    private readonly IPushNotifier _push;
    private readonly ILogger<ReservationRepository> _logger;

    public ReservationRepository(IDbConnectionFactory factory, INotificationWriter notifications, INotices notices,
        IPushNotifier push, ILogger<ReservationRepository>? logger = null)
    {
        _factory = factory;
        _notifications = notifications;
        _notices = notices;
        _push = push;
        _logger = logger ?? NullLogger<ReservationRepository>.Instance;
    }

    public async Task<LiveHold?> GetLiveHoldAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<HoldRow>($"""
            select kind AS Kind, buyer_id AS BuyerId, buyer_name AS BuyerName, expires_at AS ExpiresAt
              from (
                    select 'RESERVATION' as kind, r.buyer_id, u.full_name as buyer_name,
                           r.expires_at, 1 as priority
                      from catalog.reservations r
                      join auth.users u on u.id = r.buyer_id
                     where r.listing_id = @listingId and r.status = 'PENDING'
                    union all
                    select 'EXCHANGE', null, null, null, 2
                     where {AcceptedExchangeHolds}
                    union all
                    select 'SELLER', null, null, null, 3
                     where exists (select 1 from catalog.listings l
                                    where l.id = @listingId and l.status = 'RESERVED')
                   ) holds
             order by priority
             limit 1
            """, new { listingId });

        return row is null ? null : new LiveHold(
            Enum.TryParse<HoldKind>(row.Kind, out var kind) ? kind : HoldKind.SELLER,
            row.BuyerId, row.BuyerName, row.ExpiresAt);
    }

    public async Task<IReadOnlyDictionary<Guid, LiveHold>> GetLiveHoldsAsync(IReadOnlyList<Guid> listingIds,
        CancellationToken ct)
    {
        if (listingIds.Count == 0) return new Dictionary<Guid, LiveHold>();

        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<BatchHoldRow>("""
            select listing_id AS ListingId, kind AS Kind, buyer_id AS BuyerId,
                   buyer_name AS BuyerName, expires_at AS ExpiresAt
              from (
                    select r.listing_id, 'RESERVATION' as kind, r.buyer_id, u.full_name as buyer_name,
                           r.expires_at, 1 as priority
                      from catalog.reservations r
                      join auth.users u on u.id = r.buyer_id
                     where r.listing_id = any(@ids) and r.status = 'PENDING'
                    union all
                    select l.id, 'EXCHANGE', null, null, null, 2
                      from catalog.listings l
                     where l.id = any(@ids)
                       and exists (
                           select 1 from exchange.proposals p
                            where p.status = 'ACCEPTED'
                              and (p.target_listing_id = l.id
                                   or exists (select 1 from exchange.proposal_offered_items i
                                               where i.proposal_id = p.id and i.offered_listing_id = l.id)))
                    union all
                    select l.id, 'SELLER', null, null, null, 3
                      from catalog.listings l
                     where l.id = any(@ids) and l.status = 'RESERVED'
                   ) holds
             order by listing_id, priority
            """, new { ids = listingIds.ToArray() });

        var result = new Dictionary<Guid, LiveHold>();
        foreach (var row in rows)
        {
            if (result.ContainsKey(row.ListingId)) continue;
            result[row.ListingId] = new LiveHold(
                Enum.TryParse<HoldKind>(row.Kind, out var kind) ? kind : HoldKind.SELLER,
                row.BuyerId, row.BuyerName, row.ExpiresAt);
        }

        return result;
    }

    public async Task<IReadOnlyList<ReservationRecord>> ListLiveForBuyerAsync(Guid buyerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<ReservationRecord>($"""
            select {Columns} from catalog.reservations
             where buyer_id = @buyerId and status = 'PENDING'
             order by created_at desc
            """, new { buyerId });
        return rows.ToList();
    }

    public async Task<(IReadOnlyList<ReservationOnBook> Held, IReadOnlyList<ReservationOnBook> Waiting)>
        ListForPersonAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // The books this person is holding. The other party is the shop, so the store name wins over
        // the person's name, the same rule the thread list uses.
        var held = await db.QueryAsync<ReservationOnBook>("""
            select r.listing_id as ListingId, l.title as ListingTitle,
                   coalesce(bp.store_name, u.full_name) as CounterpartName,
                   r.created_at as CreatedAt, r.expires_at as ExpiresAt
              from catalog.reservations r
              join catalog.listings l on l.id = r.listing_id
              join auth.users u on u.id = r.seller_id
              left join auth.bookstore_profiles bp on bp.user_id = r.seller_id
             where r.buyer_id = @userId and r.status = 'PENDING'
             order by r.expires_at
            """, new { userId });

        // The books of theirs somebody is holding. Here the other party is a person, always.
        var waiting = await db.QueryAsync<ReservationOnBook>("""
            select r.listing_id as ListingId, l.title as ListingTitle,
                   u.full_name as CounterpartName,
                   r.created_at as CreatedAt, r.expires_at as ExpiresAt
              from catalog.reservations r
              join catalog.listings l on l.id = r.listing_id
              join auth.users u on u.id = r.buyer_id
             where r.seller_id = @userId and r.status = 'PENDING'
             order by r.expires_at
            """, new { userId });

        return (held.ToList(), waiting.ToList());
    }

    public async Task<int> CountWaitingAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<int>("""
            select count(*) from catalog.reservations
             where seller_id = @userId and status = 'PENDING'
            """, new { userId });
    }

    public async Task<(ReserveOutcome Outcome, ReservationRecord? Reservation)> ReserveAsync(
        Guid listingId, Guid buyerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // Serialises this buyer's own concurrent clicks. Without it the cap is a count two taps can
        // both read as one; with it the second waits, sees two, and is refused.
        await db.ExecuteAsync("select 1 from auth.users where id = @buyerId for update", new { buyerId }, tx);

        var listing = await db.QuerySingleOrDefaultAsync<ListingLockRow>("""
            select id as Id, seller_id as SellerId, status as Status, quantity as Quantity, title as Title
              from catalog.listings
             where id = @listingId and deleted_at is null
             for update
            """, new { listingId }, tx);

        if (listing is null) return (ReserveOutcome.NotFound, null);
        if (listing.SellerId == buyerId) return (ReserveOutcome.OwnListing, null);
        if (listing.Status != nameof(ListingStatus.ACTIVE)) return (ReserveOutcome.NotAvailable, null);

        // A shop with five copies keeps selling them; a hold on the listing would take the whole
        // shelf off the site. Reservations are for the one copy that has to be waited for.
        if (listing.Quantity != 1) return (ReserveOutcome.NotSingleCopy, null);

        var live = await db.ExecuteScalarAsync<int>("""
            select count(*) from catalog.reservations where buyer_id = @buyerId and status = 'PENDING'
            """, new { buyerId }, tx);
        if (live >= ReservationRules.MaxLivePerBuyer) return (ReserveOutcome.CapReached, null);

        ReservationRecord reservation;
        try
        {
            reservation = await db.QuerySingleAsync<ReservationRecord>($"""
                insert into catalog.reservations (listing_id, buyer_id, seller_id, status, expires_at)
                values (@listingId, @buyerId, @sellerId, 'PENDING', now() + interval '12 hours')
                returning {Columns}
                """, new { listingId, buyerId, sellerId = listing.SellerId }, tx);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            // Two buyers pressed reserve on the same book at the same moment: the partial unique
            // index decided which one, and this is the one it refused.
            tx.Rollback();
            return (ReserveOutcome.AlreadyHeld, null);
        }

        await db.ExecuteAsync("update catalog.listings set status = 'RESERVED' where id = @listingId",
            new { listingId }, tx);

        var buyerName = await db.ExecuteScalarAsync<string?>(
            "select full_name from auth.users where id = @buyerId", new { buyerId }, tx);

        await _notifications.WriteAsync(db, tx, new[]
        {
            new NotificationMessage(listing.SellerId, "RESERVATION_RECEIVED",
                "Someone reserved your book",
                "أحدهم حجز كتابك",
                $"“{listing.Title}” is on hold for twelve hours. Confirm the sale, or release it from the book's page.",
                $"«{listing.Title}» محجوز لمدة اثنتي عشرة ساعة. أكّد البيع أو أطلق الحجز من صفحة الكتاب.",
                "listing", listingId)
        }, ct);

        tx.Commit();

        // The mail and the push come after the commit, the same way the exchange module does it: the
        // hold is already real, and a mail server that is down must not undo it.
        await _notices.ReservationReceivedAsync(reservation.Id, listing.SellerId, listingId, listing.Title,
            reservation.ExpiresAt, ct);
        await _push.NotifyAsync(new PushNotice(
            listing.SellerId, "Someone reserved your book", "أحدهم حجز كتابك",
            $"“{listing.Title}” is on hold. Confirm the sale or release it.",
            $"«{listing.Title}» محجوز. أكّد البيع أو أطلق الحجز.",
            $"/books/{listingId}"), ct);

        return (ReserveOutcome.Reserved, reservation);
    }

    public async Task<ReservationExit> CancelAsync(Guid listingId, Guid buyerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var live = await db.QuerySingleOrDefaultAsync<ReservationRecord>($"""
            select {Columns} from catalog.reservations
             where listing_id = @listingId and buyer_id = @buyerId and status = 'PENDING'
             for update
            """, new { listingId, buyerId }, tx);

        if (live is null) return ReservationExit.NotFound;

        await db.ExecuteAsync("""
            update catalog.reservations set status = 'CANCELLED', ended_at = now() where id = @id
            """, new { id = live.Id }, tx);

        await RestoreListingAsync(db, tx, listingId, ct);
        tx.Commit();

        // Nobody is told about their own click: the buyer pressed cancel, so the buyer already knows.
        return ReservationExit.Done;
    }

    public async Task<ReservationExit> ConfirmAsync(Guid listingId, Guid sellerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var listing = await LockOwnListingAsync(db, tx, listingId, sellerId);
        if (listing is null) return ReservationExit.NotFound;
        if (listing.SellerId != sellerId) return ReservationExit.NotSeller;

        var live = await LockLiveReservationAsync(db, tx, listingId);
        if (live is null) return ReservationExit.NoLiveHold;

        await db.ExecuteAsync("""
            update catalog.reservations set status = 'CONFIRMED', ended_at = now() where id = @id
            """, new { id = live.Id }, tx);

        await db.ExecuteAsync("""
            update catalog.listings set status = 'SOLD', sold_at = now() where id = @listingId
            """, new { listingId }, tx);

        await _notifications.WriteAsync(db, tx, new[]
        {
            new NotificationMessage(live.BuyerId, "RESERVATION_CONFIRMED",
                "The seller confirmed your book",
                "أكّد البائع حجزك",
                $"“{listing.Title}” is yours. Arrange the handover with the seller.",
                $"«{listing.Title}» لك. اتفق مع البائع على التسليم.",
                "listing", listingId)
        }, ct);

        tx.Commit();

        await _push.NotifyAsync(new PushNotice(
            live.BuyerId, "The seller confirmed your book", "أكّد البائع حجزك",
            $"“{listing.Title}” is yours. Arrange the handover with the seller.",
            $"«{listing.Title}» لك. اتفق مع البائع على التسليم.",
            $"/books/{listingId}"), ct);

        return ReservationExit.Done;
    }

    public async Task<ReservationExit> ReleaseAsync(Guid listingId, Guid sellerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var listing = await LockOwnListingAsync(db, tx, listingId, sellerId);
        if (listing is null) return ReservationExit.NotFound;
        if (listing.SellerId != sellerId) return ReservationExit.NotSeller;

        var live = await LockLiveReservationAsync(db, tx, listingId);
        if (live is null) return ReservationExit.NoLiveHold;

        await db.ExecuteAsync("""
            update catalog.reservations set status = 'RELEASED', ended_at = now() where id = @id
            """, new { id = live.Id }, tx);

        await RestoreListingAsync(db, tx, listingId, ct);

        await _notifications.WriteAsync(db, tx, new[]
        {
            new NotificationMessage(live.BuyerId, "RESERVATION_RELEASED",
                "The hold on your book ended",
                "انتهى حجز الكتاب",
                $"The seller released “{listing.Title}”. It is back on the shelf.",
                $"أطلق البائع «{listing.Title}». عاد إلى الرف.",
                "listing", listingId)
        }, ct);

        tx.Commit();

        await _push.NotifyAsync(new PushNotice(
            live.BuyerId, "The hold on your book ended", "انتهى حجز الكتاب",
            $"The seller released “{listing.Title}”. It is back on the shelf.",
            $"أطلق البائع «{listing.Title}». عاد إلى الرف.",
            $"/books/{listingId}"), ct);

        return ReservationExit.Done;
    }

    public async Task<bool> CloseForSellerStatusAsync(Guid listingId, Guid sellerId, ListingStatus target,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var listing = await LockOwnListingAsync(db, tx, listingId, sellerId);
        if (listing is null || listing.SellerId != sellerId) return false;

        var live = await LockLiveReservationAsync(db, tx, listingId);
        if (live is null) return false;

        // The seller moved the book somewhere else while a buyer was holding it. The sale is not
        // blocked: a book sold over WhatsApp is the common case. The hold ends under the status the
        // move deserves, and the buyer is told at once, because that message is the wasted trip
        // caught.
        var reservationStatus = target switch
        {
            ListingStatus.SOLD => nameof(ReservationStatus.SOLD_ELSEWHERE),
            ListingStatus.ACTIVE => nameof(ReservationStatus.RELEASED),
            _ => nameof(ReservationStatus.CANCELLED)
        };

        await db.ExecuteAsync("""
            update catalog.reservations set status = @reservationStatus, ended_at = now() where id = @id
            """, new { reservationStatus, id = live.Id }, tx);

        var soldAt = target is ListingStatus.SOLD or ListingStatus.EXCHANGED ? DateTimeOffset.UtcNow : (DateTimeOffset?)null;
        await db.ExecuteAsync("""
            update catalog.listings set status = @status, sold_at = @soldAt where id = @listingId
            """, new { status = target.ToString(), soldAt, listingId }, tx);

        if (reservationStatus == nameof(ReservationStatus.SOLD_ELSEWHERE))
        {
            await _notifications.WriteAsync(db, tx, new[]
            {
                new NotificationMessage(live.BuyerId, "RESERVATION_SOLD_ELSEWHERE",
                    "The book you reserved was sold",
                    "بيع الكتاب الذي حجزته",
                    $"The seller marked “{listing.Title}” sold while you were holding it. Do not make the trip.",
                    $"علّم البائع «{listing.Title}» كمبيع وأنت تحجزه. لا تذهب لاستلامه.",
                    "listing", listingId)
            }, ct);
        }
        else
        {
            var (titleEn, titleAr, bodyEn, bodyAr) = target == ListingStatus.ACTIVE
                ? ("The hold on your book ended", "انتهى حجز الكتاب",
                   $"The seller released “{listing.Title}”. It is back on the shelf.",
                   $"أطلق البائع «{listing.Title}». عاد إلى الرف.")
                : ("The book you reserved is no longer available", "الكتاب الذي حجزته لم يعد متاحًا",
                   $"The seller took “{listing.Title}” off the market. Your hold has ended.",
                   $"رفع البائع «{listing.Title}» من السوق. انتهى حجزك.");

            await _notifications.WriteAsync(db, tx, new[]
            {
                new NotificationMessage(live.BuyerId, target == ListingStatus.ACTIVE
                    ? "RESERVATION_RELEASED" : "RESERVATION_CANCELLED",
                    titleEn, titleAr, bodyEn, bodyAr, "listing", listingId)
            }, ct);
        }

        tx.Commit();

        if (reservationStatus == nameof(ReservationStatus.SOLD_ELSEWHERE))
        {
            await _notices.ReservationSoldElsewhereAsync(live.Id, live.BuyerId, listingId, listing.Title, ct);
            await _push.NotifyAsync(new PushNotice(
                live.BuyerId, "The book you reserved was sold", "بيع الكتاب الذي حجزته",
                $"The seller marked “{listing.Title}” sold while you were holding it. Do not make the trip.",
                $"علّم البائع «{listing.Title}» كمبيع وأنت تحجزه. لا تذهب لاستلامه.",
                $"/books/{listingId}"), ct);
        }
        else
        {
            await _push.NotifyAsync(new PushNotice(
                live.BuyerId, "Your hold ended", "انتهى حجزك",
                $"“{listing.Title}” is no longer held for you.",
                $"«{listing.Title}» لم يعد محجوزًا لك.",
                $"/books/{listingId}"), ct);
        }

        return true;
    }

    public async Task<bool> CloseForModerationAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var live = await LockLiveReservationAsync(db, tx, listingId);
        if (live is null) return false;

        await db.ExecuteAsync("""
            update catalog.reservations set status = 'CANCELLED', ended_at = now() where id = @id
            """, new { id = live.Id }, tx);

        var title = await db.ExecuteScalarAsync<string>(
            "select title from catalog.listings where id = @listingId", new { listingId }, tx) ?? "the book";

        await _notifications.WriteAsync(db, tx, new[]
        {
            new NotificationMessage(live.BuyerId, "RESERVATION_CANCELLED",
                "The book you reserved is no longer available",
                "الكتاب الذي حجزته لم يعد متاحًا",
                $"“{title}” was taken off the market for review. Your hold has ended.",
                $"رُفع «{title}» من السوق للمراجعة. انتهى حجزك.",
                "listing", listingId)
        }, ct);

        tx.Commit();

        await _push.NotifyAsync(new PushNotice(
            live.BuyerId, "The book you reserved is no longer available",
            "الكتاب الذي حجزته لم يعد متاحًا",
            $"“{title}” was taken off the market for review. Your hold has ended.",
            $"رُفع «{title}» من السوق للمراجعة. انتهى حجزك.",
            $"/books/{listingId}"), ct);

        return true;
    }

    public async Task<int> ExpireDueAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var due = (await db.QueryAsync<DueRow>("""
            select r.id as Id, r.listing_id as ListingId, r.buyer_id as BuyerId,
                   l.title as Title, l.quantity as Quantity
              from catalog.reservations r
              join catalog.listings l on l.id = r.listing_id
             where r.status = 'PENDING' and r.expires_at <= now()
             order by r.expires_at
             for update of r skip locked
             limit 200
            """, transaction: tx)).ToList();

        if (due.Count == 0)
        {
            tx.Commit();
            return 0;
        }

        var expired = new List<(DueRow Row, Guid ReservationId)>();

        foreach (var row in due)
        {
            await db.ExecuteAsync("""
                update catalog.reservations set status = 'EXPIRED', ended_at = now() where id = @id
                """, new { id = row.Id }, tx);

            await RestoreListingAsync(db, tx, row.ListingId, ct);

            await _notifications.WriteAsync(db, tx, new[]
            {
                new NotificationMessage(row.BuyerId, "RESERVATION_EXPIRED",
                    "Your hold ran out",
                    "انتهت مدة حجزك",
                    $"The twelve hours on “{row.Title}” are up, so it is back on the shelf.",
                    $"انتهت مدة الاثنتي عشرة ساعة لـ«{row.Title}»، وعاد إلى الرف.",
                    "listing", row.ListingId)
            }, ct);

            expired.Add((row, row.Id));
        }

        tx.Commit();

        foreach (var (row, _) in expired)
        {
            await _push.NotifyAsync(new PushNotice(
                row.BuyerId, "Your hold ran out", "انتهت مدة حجزك",
                $"The twelve hours on “{row.Title}” are up, so it is back on the shelf.",
                $"انتهت مدة الاثنتي عشرة ساعة لـ«{row.Title}»، وعاد إلى الرف.",
                $"/books/{row.ListingId}"), ct);
        }

        return expired.Count;
    }

    /// <summary>
    /// Puts a listing back on the shelf after its hold ends, unless something else is holding it.
    /// The exchange check is the whole point: an accepted swap also means RESERVED, and it does not
    /// expire, so the timer must not release it.
    /// </summary>
    private static async Task RestoreListingAsync(
        System.Data.IDbConnection db, System.Data.IDbTransaction tx, Guid listingId, CancellationToken ct)
    {
        var stillHeld = await db.ExecuteScalarAsync<bool>($"select {AcceptedExchangeHolds}", new { listingId }, tx);
        if (stillHeld) return;

        // ACTIVE at zero stock is forbidden by listings_active_has_stock, so a listing whose last
        // copy has gone is EXPIRED instead of on sale with nothing to sell.
        await db.ExecuteAsync("""
            update catalog.listings
               set status = case when quantity >= 1 then 'ACTIVE' else 'EXPIRED' end
             where id = @listingId and status = 'RESERVED'
            """, new { listingId }, tx);
    }

    private static Task<ListingLockRow?> LockOwnListingAsync(
        System.Data.IDbConnection db, System.Data.IDbTransaction tx, Guid listingId, Guid sellerId) =>
        db.QuerySingleOrDefaultAsync<ListingLockRow>("""
            select id as Id, seller_id as SellerId, status as Status, quantity as Quantity, title as Title
              from catalog.listings
             where id = @listingId and deleted_at is null
             for update
            """, new { listingId }, tx);

    private static Task<ReservationRecord?> LockLiveReservationAsync(
        System.Data.IDbConnection db, System.Data.IDbTransaction tx, Guid listingId) =>
        db.QuerySingleOrDefaultAsync<ReservationRecord>($"""
            select {Columns} from catalog.reservations
             where listing_id = @listingId and status = 'PENDING'
             for update
            """, new { listingId }, tx);

    private sealed class ListingLockRow
    {
        public Guid Id { get; init; }
        public Guid SellerId { get; init; }
        public string Status { get; init; } = string.Empty;
        public int Quantity { get; init; }
        public string Title { get; init; } = string.Empty;
    }

    private sealed class DueRow
    {
        public Guid Id { get; init; }
        public Guid ListingId { get; init; }
        public Guid BuyerId { get; init; }
        public string Title { get; init; } = string.Empty;
        public int Quantity { get; init; }
    }

    private sealed class BatchHoldRow
    {
        public Guid ListingId { get; init; }
        public string Kind { get; init; } = string.Empty;
        public Guid? BuyerId { get; init; }
        public string? BuyerName { get; init; }
        public DateTimeOffset? ExpiresAt { get; init; }
    }

    private sealed class HoldRow
    {
        public string Kind { get; init; } = string.Empty;
        public Guid? BuyerId { get; init; }
        public string? BuyerName { get; init; }
        public DateTimeOffset? ExpiresAt { get; init; }
    }
}
