using Azbakeya.Application.Abstractions;
using Dapper;
using Npgsql;

namespace Azbakeya.Infrastructure.Database;

/// <summary>
/// Exchange proposals. Acceptance is the delicate part: the proposal, the target listing and every
/// offered listing are locked in one transaction, and the schema's two partial unique indexes are
/// the last line of defence against a book being committed to two exchanges at once.
/// </summary>
public sealed class ExchangeRepository : IExchangeRepository
{
    private const string Columns = """
        id AS Id, conversation_id AS ConversationId, parent_proposal_id AS ParentProposalId,
        proposer_id AS ProposerId, receiver_id AS ReceiverId, target_listing_id AS TargetListingId,
        cash_difference_egp AS CashDifferenceEgp, status AS Status, created_at AS CreatedAt,
        updated_at AS UpdatedAt, expires_at AS ExpiresAt, completed_at AS CompletedAt
        """;

    private readonly IDbConnectionFactory _factory;
    private readonly IOutboxWriter _outbox;
    private readonly INotificationWriter _notifications;
    private readonly IPushNotifier _push;

    public ExchangeRepository(IDbConnectionFactory factory, IOutboxWriter outbox, INotificationWriter notifications,
        IPushNotifier push)
    {
        _factory = factory;
        _outbox = outbox;
        _notifications = notifications;
        _push = push;
    }

    public async Task<ProposalRecord> CreateAsync(NewProposal proposal, IReadOnlyList<Guid> offeredListingIds, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var created = await db.QuerySingleAsync<ProposalRecord>($"""
            insert into exchange.proposals
                (conversation_id, parent_proposal_id, proposer_id, receiver_id, target_listing_id,
                 cash_difference_egp, expires_at)
            values (@ConversationId, @ParentProposalId, @ProposerId, @ReceiverId, @TargetListingId,
                    @CashDifferenceEgp, @ExpiresAt)
            returning {Columns}
            """, proposal, tx);

        foreach (var listingId in offeredListingIds.Distinct())
        {
            await db.ExecuteAsync("""
                insert into exchange.proposal_offered_items (proposal_id, offered_listing_id)
                values (@proposalId, @listingId)
                """, new { proposalId = created.Id, listingId }, tx);
        }

        await _notifications.WriteAsync(db, tx, new[]
        {
            new NotificationMessage(created.ReceiverId, "EXCHANGE_PROPOSAL", "New exchange proposal",
                "عرض تبادل جديد", "Someone offered you a swap for one of your books.",
                "اقترح عليك أحدهم تبادلًا لأحد كتبك.", "exchange_proposal", created.Id)
        }, ct);

        await _outbox.PublishAsync(db, tx, "exchange.proposal.created", "exchange_proposal", created.Id,
            new { proposalId = created.Id, target = created.TargetListingId }, ct);

        tx.Commit();

        // Same courtesy as the row above, and after the commit for the same reason.
        await _push.NotifyAsync(new PushNotice(
            created.ReceiverId, "New exchange proposal", "عرض تبادل جديد",
            "Someone offered you a swap for one of your books.",
            "اقترح عليك أحدهم تبادلًا لأحد كتبك.", "/exchanges"), ct);

        return created;
    }

    public async Task<ProposalRecord?> GetAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<ProposalRecord>(
            $"select {Columns} from exchange.proposals where id = @id", new { id });
    }

    public async Task<IReadOnlyList<OfferedItem>> GetItemsAsync(Guid proposalId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<OfferedItem>("""
            select proposal_id as ProposalId, offered_listing_id as OfferedListingId, is_accepted as IsAccepted
              from exchange.proposal_offered_items where proposal_id = @proposalId
            """, new { proposalId });
        return rows.ToList();
    }

    public async Task<IReadOnlyList<ProposalRecord>> ListForUserAsync(Guid userId, int limit, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<ProposalRecord>($"""
            select {Columns} from exchange.proposals
             where proposer_id = @userId or receiver_id = @userId
             order by created_at desc limit @limit
            """, new { userId, limit });
        return rows.ToList();
    }

    public async Task<(AcceptOutcome Outcome, ProposalRecord? Proposal)> AcceptAsync(
        Guid proposalId, Guid receiverId, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var proposal = await db.QuerySingleOrDefaultAsync<ProposalRecord>(
            $"select {Columns} from exchange.proposals where id = @proposalId for update", new { proposalId }, tx);

        if (proposal is null) return (AcceptOutcome.NotFound, null);
        if (proposal.ReceiverId != receiverId) return (AcceptOutcome.NotReceiver, proposal);

        if (proposal.Status == "PENDING" && proposal.ExpiresAt is { } expiresAt && expiresAt <= now)
        {
            await db.ExecuteAsync(
                "update exchange.proposals set status = 'EXPIRED' where id = @proposalId", new { proposalId }, tx);
            tx.Commit();
            return (AcceptOutcome.Expired, proposal with { Status = "EXPIRED" });
        }

        if (proposal.Status != "PENDING") return (AcceptOutcome.NotPending, proposal);

        var target = await db.QuerySingleOrDefaultAsync<ListingLockRow>("""
            select id as Id, seller_id as SellerId, status as Status, quantity as Quantity
              from catalog.listings where id = @id for update
            """, new { id = proposal.TargetListingId }, tx);

        if (target is null || target.SellerId != receiverId) return (AcceptOutcome.ListingNotOwned, proposal);
        if (target.Status != "ACTIVE" || target.Quantity < 1) return (AcceptOutcome.TargetUnavailable, proposal);

        var offeredIds = (await db.QueryAsync<Guid>(
            "select offered_listing_id from exchange.proposal_offered_items where proposal_id = @proposalId",
            new { proposalId }, tx)).ToArray();

        if (offeredIds.Length == 0) return (AcceptOutcome.OfferedUnavailable, proposal);

        var offered = (await db.QueryAsync<ListingLockRow>("""
            select id as Id, seller_id as SellerId, status as Status, quantity as Quantity
              from catalog.listings where id = any(@offeredIds) order by id for update
            """, new { offeredIds }, tx)).ToList();

        if (offered.Count != offeredIds.Length) return (AcceptOutcome.OfferedUnavailable, proposal);
        if (offered.Any(o => o.SellerId != proposal.ProposerId)) return (AcceptOutcome.ListingNotOwned, proposal);
        if (offered.Any(o => o.Status != "ACTIVE" || o.Quantity < 1)) return (AcceptOutcome.OfferedUnavailable, proposal);

        try
        {
            var accepted = await db.QuerySingleAsync<ProposalRecord>($"""
                update exchange.proposals set status = 'ACCEPTED' where id = @proposalId
                returning {Columns}
                """, new { proposalId }, tx);

            await db.ExecuteAsync("""
                update exchange.proposal_offered_items set is_accepted = true where proposal_id = @proposalId
                """, new { proposalId }, tx);

            // Both sides leave the market for the duration of the handover.
            await db.ExecuteAsync("""
                update catalog.listings set status = 'RESERVED'
                 where id = @targetListingId or id = any(@offeredIds)
                """, new { targetListingId = proposal.TargetListingId, offeredIds }, tx);

            await _notifications.WriteAsync(db, tx, new[]
            {
                new NotificationMessage(proposal.ProposerId, "EXCHANGE_ACCEPTED", "Exchange accepted",
                    "تم قبول التبادل", "Your exchange proposal was accepted. Arrange the handover in chat.",
                    "تم قبول عرض التبادل. اتفقا على التسليم في المحادثة.", "exchange_proposal", proposalId)
            }, ct);

            await _outbox.PublishAsync(db, tx, "exchange.proposal.accepted", "exchange_proposal", proposalId,
                new { proposalId, proposal.TargetListingId, offeredIds }, ct);

            tx.Commit();

            await _push.NotifyAsync(new PushNotice(
                proposal.ProposerId, "Exchange accepted", "تم قبول التبادل",
                "Your exchange proposal was accepted. Arrange the handover in chat.",
                "تم قبول عرض التبادل. اتفقا على التسليم في المحادثة.", "/exchanges"), ct);

            return (AcceptOutcome.Accepted, accepted);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            // One of the two partial unique indexes fired: this book is already committed elsewhere.
            tx.Rollback();
            return (AcceptOutcome.AlreadyCommitted, null);
        }
    }

    public async Task<(bool Changed, string? Error, ProposalRecord? Proposal)> TransitionAsync(
        Guid proposalId, Guid userId, string action, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var proposal = await db.QuerySingleOrDefaultAsync<ProposalRecord>(
            $"select {Columns} from exchange.proposals where id = @proposalId for update", new { proposalId }, tx);

        if (proposal is null) return (false, "Proposal not found.", null);

        switch (action.ToLowerInvariant())
        {
            case "decline":
                if (proposal.ReceiverId != userId) return (false, "Only the receiver can decline.", proposal);
                if (proposal.Status != "PENDING") return (false, "Only a pending proposal can be declined.", proposal);
                break;

            case "counter":
                if (proposal.ReceiverId != userId) return (false, "Only the receiver can counter.", proposal);
                if (proposal.Status != "PENDING") return (false, "Only a pending proposal can be countered.", proposal);
                break;

            case "cancel":
                if (proposal.ProposerId != userId) return (false, "Only the proposer can cancel.", proposal);
                if (proposal.Status != "PENDING") return (false, "Only a pending proposal can be cancelled.", proposal);
                break;

            case "complete":
                if (proposal.ProposerId != userId && proposal.ReceiverId != userId)
                    return (false, "You are not part of this proposal.", proposal);
                if (proposal.Status != "ACCEPTED") return (false, "Only an accepted proposal can be completed.", proposal);
                break;

            default:
                return (false, "Unknown action.", proposal);
        }

        var target = action.ToLowerInvariant() switch
        {
            "decline" => "DECLINED",
            "counter" => "COUNTERED",
            "cancel" => "CANCELLED",
            _ => "COMPLETED"
        };

        var updated = await db.QuerySingleAsync<ProposalRecord>($"""
            update exchange.proposals
               set status = @target,
                   completed_at = case when @target = 'COMPLETED' then @now else completed_at end
             where id = @proposalId
            returning {Columns}
            """, new { target, now, proposalId }, tx);

        Guid? completedRecipient = null;
        if (target == "COMPLETED")
        {
            var offeredIds = (await db.QueryAsync<Guid>(
                "select offered_listing_id from exchange.proposal_offered_items where proposal_id = @proposalId",
                new { proposalId }, tx)).ToArray();

            await db.ExecuteAsync("""
                update catalog.listings
                   set status = 'EXCHANGED', sold_at = @now
                 where id = @targetListingId or id = any(@offeredIds)
                """, new { targetListingId = proposal.TargetListingId, offeredIds, now }, tx);

            completedRecipient = proposal.ProposerId == userId ? proposal.ReceiverId : proposal.ProposerId;

            await _notifications.WriteAsync(db, tx, new[]
            {
                new NotificationMessage(completedRecipient.Value,
                    "EXCHANGE_COMPLETED", "Exchange completed", "تم إتمام التبادل",
                    "The exchange is marked as completed.", "تم تسجيل إتمام التبادل.",
                    "exchange_proposal", proposalId)
            }, ct);
        }

        await _outbox.PublishAsync(db, tx, $"exchange.proposal.{target.ToLowerInvariant()}", "exchange_proposal",
            proposalId, new { proposalId, target }, ct);

        tx.Commit();

        if (completedRecipient is { } recipient)
        {
            await _push.NotifyAsync(new PushNotice(
                recipient, "Exchange completed", "تم إتمام التبادل",
                "The exchange is marked as completed.", "تم تسجيل إتمام التبادل.", "/exchanges"), ct);
        }

        return (true, null, updated);
    }

    public async Task<int> ExpireStaleAsync(DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("""
            update exchange.proposals set status = 'EXPIRED'
             where status = 'PENDING' and expires_at is not null and expires_at <= @now
            """, new { now });
    }

    private sealed class ListingLockRow
    {
        public Guid Id { get; init; }
        public Guid SellerId { get; init; }
        public string Status { get; init; } = "ACTIVE";
        public int Quantity { get; init; }
    }
}
