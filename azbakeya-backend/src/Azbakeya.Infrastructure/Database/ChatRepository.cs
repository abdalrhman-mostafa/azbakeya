using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class ChatRepository : IChatRepository
{
    private readonly IDbConnectionFactory _factory;
    private readonly INotificationWriter _notifications;
    private readonly IPushNotifier _push;

    public ChatRepository(IDbConnectionFactory factory, INotificationWriter notifications, IPushNotifier push)
    {
        _factory = factory;
        _notifications = notifications;
        _push = push;
    }

    public async Task<ConversationRecord?> GetConversationAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<ConversationRecord>("""
            select id as Id, listing_id as ListingId, buyer_id as BuyerId, seller_id as SellerId
              from chat.conversations where id = @id
            """, new { id });
    }

    public async Task<ConversationRecord> GetOrCreateConversationAsync(Guid listingId, Guid buyerId, Guid sellerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<ConversationRecord>("""
            insert into chat.conversations (listing_id, buyer_id, seller_id)
            values (@listingId, @buyerId, @sellerId)
            on conflict (listing_id, buyer_id) do update set listing_id = excluded.listing_id
            returning id as Id, listing_id as ListingId, buyer_id as BuyerId, seller_id as SellerId
            """, new { listingId, buyerId, sellerId });
    }

    public async Task<ConversationRecord> GetOrCreateDirectConversationAsync(Guid one, Guid other, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // One direct thread per pair, in either direction. The insert is allowed to lose the race and
        // do nothing, because the partial unique index decides which row survives; the select then
        // returns whichever one exists, including the one the other side created.
        await db.ExecuteAsync(@"
            insert into chat.conversations (listing_id, buyer_id, seller_id)
            values (null, @one, @other)
            on conflict (least(buyer_id, seller_id), greatest(buyer_id, seller_id)) where listing_id is null
            do nothing
            ", new { one, other });
        return await db.QuerySingleAsync<ConversationRecord>(@"
            select id as Id, listing_id as ListingId, buyer_id as BuyerId, seller_id as SellerId
              from chat.conversations
             where listing_id is null
               and least(buyer_id, seller_id) = least(@one, @other)
               and greatest(buyer_id, seller_id) = greatest(@one, @other)
            ", new { one, other });
    }

    public async Task<IReadOnlyList<ConversationSummary>> ListConversationsAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<ConversationSummary>("""
            select c.id as Id, c.listing_id as ListingId, l.title as ListingTitle,
                   c.buyer_id as BuyerId, c.seller_id as SellerId,
                   case when c.buyer_id = @userId then c.seller_id else c.buyer_id end as CounterpartId,
                   u.full_name as CounterpartName,
                   case when c.buyer_id = @userId then c.buyer_unread else c.seller_unread end as Unread,
                   c.last_message_at as LastMessageAt, c.created_at as CreatedAt
              from chat.conversations c
              -- A direct thread has no listing, so the title comes back null rather than the row vanishing.
              left join catalog.listings l on l.id = c.listing_id
              join auth.users u on u.id = case when c.buyer_id = @userId then c.seller_id else c.buyer_id end
             where c.buyer_id = @userId or c.seller_id = @userId
             order by c.last_message_at desc
            """, new { userId });
        return rows.ToList();
    }

    public async Task<IReadOnlyList<ChatMessage>> GetMessagesAsync(Guid conversationId, DateTimeOffset? before, int limit, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<ChatMessage>("""
            select id as Id, conversation_id as ConversationId, sender_id as SenderId,
                   message_type as MessageType, body as Body, read_at as ReadAt, created_at as CreatedAt,
                   payload::text as Payload
              from chat.messages
             where conversation_id = @conversationId
               and deleted_at is null
               and (@before::timestamptz is null or created_at < @before)
             order by created_at desc
             limit @limit
            """, new { conversationId, before, limit });
        return rows.Reverse().ToList();
    }

    public async Task<ChatMessage> AddMessageAsync(Guid conversationId, Guid senderId, Guid recipientId, string body,
        CancellationToken ct, string? payload = null)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // The row comes back in the shape GetMessagesAsync reads it: the same eight columns, in the
        // same names. Dapper picks a record's constructor by matching its parameters to the columns,
        // so a returning clause missing payload left every message unmaterialisable and every send a
        // 500. An ordinary message does not send the payload parameter at all - only a request has one.
        var message = payload is null
            ? await db.QuerySingleAsync<ChatMessage>("""
                insert into chat.messages (conversation_id, sender_id, message_type, body)
                values (@conversationId, @senderId, 'TEXT', @body)
                returning id as Id, conversation_id as ConversationId, sender_id as SenderId,
                          message_type as MessageType, body as Body, read_at as ReadAt, created_at as CreatedAt,
                          payload::text as Payload
                """, new { conversationId, senderId, body }, tx)
            : await db.QuerySingleAsync<ChatMessage>("""
                insert into chat.messages (conversation_id, sender_id, message_type, body, payload)
                values (@conversationId, @senderId, 'TEXT', @body, @payload::jsonb)
                returning id as Id, conversation_id as ConversationId, sender_id as SenderId,
                          message_type as MessageType, body as Body, read_at as ReadAt, created_at as CreatedAt,
                          payload::text as Payload
                """, new { conversationId, senderId, body, payload }, tx);

        await db.ExecuteAsync("""
            update chat.conversations
               set last_message_at = now(),
                   buyer_unread  = case when buyer_id  = @recipientId then buyer_unread + 1 else buyer_unread end,
                   seller_unread = case when seller_id = @recipientId then seller_unread + 1 else seller_unread end
             where id = @conversationId
            """, new { conversationId, recipientId }, tx);

        // The bell has to ring, not only the thread counter move. Written after the conversation
        // update above, which holds that row: two messages arriving at once are serialised here, so
        // the unread notification is refreshed rather than duplicated. One unread row per
        // conversation, carrying the latest line.
        var preview = body.Length <= 140 ? body : string.Concat(body.AsSpan(0, 140), "…");
        await _notifications.WriteOrRefreshAsync(db, tx, new NotificationMessage(
            recipientId, "MESSAGE", "New message", "رسالة جديدة",
            preview, preview, "conversation", conversationId), ct);

        tx.Commit();

        // After the commit, never inside it. The message is accepted at this point, and a push
        // service that is slow, down or holding a stale subscription must not keep a database
        // transaction open or turn a sent message into a failed request. Push is its own switch,
        // so this asks about push and not about the in-app row written above.
        await _push.NotifyAsync(new PushNotice(
            recipientId, "New message", "رسالة جديدة", preview, preview,
            $"/messages?c={conversationId}"), ct);

        return message;
    }

    public async Task<bool> IsBlockedAsync(Guid one, Guid other, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>("""
            select exists (
                select 1 from chat.blocks
                 where (blocker_id = @one and blocked_id = @other)
                    or (blocker_id = @other and blocked_id = @one))
            """, new { one, other });
    }

    public async Task BlockAsync(Guid blockerId, Guid blockedId, CancellationToken ct)
    {
        if (blockerId == blockedId) return;

        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into chat.blocks (blocker_id, blocked_id)
            values (@blockerId, @blockedId)
            on conflict (blocker_id, blocked_id) do nothing
            """, new { blockerId, blockedId });
    }

    public async Task UnblockAsync(Guid blockerId, Guid blockedId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            delete from chat.blocks where blocker_id = @blockerId and blocked_id = @blockedId
            """, new { blockerId, blockedId });
    }

    public async Task<IReadOnlyList<Guid>> BlockedIdsAsync(Guid blockerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<Guid>(
            "select blocked_id from chat.blocks where blocker_id = @blockerId order by created_at desc",
            new { blockerId });
        return rows.ToList();
    }

    public async Task<int> CountSentSinceAsync(Guid senderId, Guid? recipientId, DateTimeOffset since, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        if (recipientId is { } recipient)
        {
            return await db.ExecuteScalarAsync<int>("""
                select count(*)::int
                  from chat.messages m
                  join chat.conversations c on c.id = m.conversation_id
                 where m.sender_id = @senderId
                   and m.created_at >= @since
                   and ((c.buyer_id = @senderId and c.seller_id = @recipient)
                     or (c.seller_id = @senderId and c.buyer_id = @recipient))
                """, new { senderId, recipient, since });
        }

        return await db.ExecuteScalarAsync<int>("""
            select count(*)::int from chat.messages
             where sender_id = @senderId and created_at >= @since
            """, new { senderId, since });
    }

    public async Task<ChatUnread> GetUnreadAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // One indexed read over the caller's own conversations: this is the number behind the badge
        // in the nav, and it is asked for on a timer, so it must stay cheap.
        var row = await db.QuerySingleAsync<ChatUnread>("""
            select count(*)::int as Conversations,
                   coalesce(sum(case when buyer_id = @userId then buyer_unread else seller_unread end), 0)::int as Messages
              from chat.conversations
             where (buyer_id = @userId and buyer_unread > 0)
                or (seller_id = @userId and seller_unread > 0)
            """, new { userId });
        return row;
    }

    public async Task<IReadOnlyList<SentRequest>> ListSentRequestsAsync(Guid buyerId, int limit, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<SentRequest>("""
            select m.id                as MessageId,
                   m.conversation_id   as ConversationId,
                   c.seller_id         as SellerId,
                   coalesce(bp.store_name, u.full_name) as SellerName,
                   m.created_at        as SentAt,
                   m.payload::text     as Payload,
                   last.body           as LastMessage,
                   last.created_at     as LastMessageAt,
                   last.sender_id      as LastSenderId
              from chat.messages m
              join chat.conversations c on c.id = m.conversation_id
              join auth.users u on u.id = c.seller_id
              left join auth.bookstore_profiles bp on bp.user_id = c.seller_id
              left join lateral (
                    select body, created_at, sender_id
                      from chat.messages
                     where conversation_id = m.conversation_id and id <> m.id
                     order by created_at desc
                     limit 1
              ) last on true
             where m.sender_id = @buyerId and m.payload is not null
             order by m.created_at desc
             limit @limit
            """, new { buyerId, limit });
        return rows.ToList();
    }

    public async Task<int> CountUnreadInConversationAsync(Guid conversationId, Guid readerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<int>("""
            select count(*) from chat.messages
             where conversation_id = @conversationId and sender_id <> @readerId and read_at is null
            """, new { conversationId, readerId });
    }

    public async Task MarkReadAsync(Guid conversationId, Guid readerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        await db.ExecuteAsync("""
            update chat.messages set read_at = now()
             where conversation_id = @conversationId and sender_id <> @readerId and read_at is null
            """, new { conversationId, readerId }, tx);

        await db.ExecuteAsync("""
            update chat.conversations
               set buyer_unread  = case when buyer_id  = @readerId then 0 else buyer_unread end,
                   seller_unread = case when seller_id = @readerId then 0 else seller_unread end
             where id = @conversationId
            """, new { conversationId, readerId }, tx);

        // Reading the thread clears its bell entry in the same breath, so the badge and the thread
        // can never disagree about whether something is waiting.
        await db.ExecuteAsync("""
            update notifications.notifications set read_at = now()
             where recipient_id = @readerId
               and type = 'MESSAGE'
               and entity_id = @conversationId
               and read_at is null
            """, new { conversationId, readerId }, tx);

        tx.Commit();
    }
}
