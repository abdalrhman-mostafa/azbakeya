namespace Azbakeya.Application.Abstractions;

public sealed record ConversationSummary(
    Guid Id, Guid ListingId, string ListingTitle, Guid BuyerId, Guid SellerId,
    Guid CounterpartId, string? CounterpartName, int Unread, DateTimeOffset LastMessageAt,
    DateTimeOffset CreatedAt);

public sealed record ChatMessage(
    Guid Id, Guid ConversationId, Guid SenderId, string MessageType, string? Body,
    DateTimeOffset? ReadAt, DateTimeOffset CreatedAt);

public sealed record ConversationRecord(Guid Id, Guid ListingId, Guid BuyerId, Guid SellerId);

public interface IChatRepository
{
    Task<ConversationRecord?> GetConversationAsync(Guid id, CancellationToken ct);
    Task<ConversationRecord> GetOrCreateConversationAsync(Guid listingId, Guid buyerId, Guid sellerId, CancellationToken ct);
    Task<IReadOnlyList<ConversationSummary>> ListConversationsAsync(Guid userId, CancellationToken ct);
    Task<IReadOnlyList<ChatMessage>> GetMessagesAsync(Guid conversationId, DateTimeOffset? before, int limit, CancellationToken ct);
    Task<ChatMessage> AddMessageAsync(Guid conversationId, Guid senderId, Guid recipientId, string body, CancellationToken ct);
    Task MarkReadAsync(Guid conversationId, Guid readerId, CancellationToken ct);
}
