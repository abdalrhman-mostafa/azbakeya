using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class ChatRepository : IChatRepository
{
    private readonly IDbConnectionFactory _factory;

    public ChatRepository(IDbConnectionFactory factory) => _factory = factory;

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
              join catalog.listings l on l.id = c.listing_id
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
                   message_type as MessageType, body as Body, read_at as ReadAt, created_at as CreatedAt
              from chat.messages
             where conversation_id = @conversationId
               and deleted_at is null
               and (@before::timestamptz is null or created_at < @before)
             order by created_at desc
             limit @limit
            """, new { conversationId, before, limit });
        return rows.Reverse().ToList();
    }

    public async Task<ChatMessage> AddMessageAsync(Guid conversationId, Guid senderId, Guid recipientId, string body, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var message = await db.QuerySingleAsync<ChatMessage>("""
            insert into chat.messages (conversation_id, sender_id, message_type, body)
            values (@conversationId, @senderId, 'TEXT', @body)
            returning id as Id, conversation_id as ConversationId, sender_id as SenderId,
                      message_type as MessageType, body as Body, read_at as ReadAt, created_at as CreatedAt
            """, new { conversationId, senderId, body }, tx);

        await db.ExecuteAsync("""
            update chat.conversations
               set last_message_at = now(),
                   buyer_unread  = case when buyer_id  = @recipientId then buyer_unread + 1 else buyer_unread end,
                   seller_unread = case when seller_id = @recipientId then seller_unread + 1 else seller_unread end
             where id = @conversationId
            """, new { conversationId, recipientId }, tx);

        tx.Commit();
        return message;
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

        tx.Commit();
    }
}
