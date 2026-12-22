namespace Azbakeya.Application.Abstractions;

public sealed record ConversationSummary(
    Guid Id, Guid ListingId, string ListingTitle, Guid BuyerId, Guid SellerId,
    Guid CounterpartId, string? CounterpartName, int Unread, DateTimeOffset LastMessageAt,
    DateTimeOffset CreatedAt);

public sealed record ChatMessage(
    Guid Id, Guid ConversationId, Guid SenderId, string MessageType, string? Body,
    DateTimeOffset? ReadAt, DateTimeOffset CreatedAt);

public sealed record ConversationRecord(Guid Id, Guid ListingId, Guid BuyerId, Guid SellerId);

/// <summary>
/// How much is waiting for one person: threads with something unread, and the messages in them.
/// The nav badge counts messages; the thread list already knows which thread is which.
/// </summary>
public sealed record ChatUnread(int Conversations, int Messages)
{
    public static readonly ChatUnread None = new(0, 0);
}

public interface IChatRepository
{
    Task<ConversationRecord?> GetConversationAsync(Guid id, CancellationToken ct);
    Task<ConversationRecord> GetOrCreateConversationAsync(Guid listingId, Guid buyerId, Guid sellerId, CancellationToken ct);
    Task<IReadOnlyList<ConversationSummary>> ListConversationsAsync(Guid userId, CancellationToken ct);
    Task<IReadOnlyList<ChatMessage>> GetMessagesAsync(Guid conversationId, DateTimeOffset? before, int limit, CancellationToken ct);
    Task<ChatMessage> AddMessageAsync(Guid conversationId, Guid senderId, Guid recipientId, string body, CancellationToken ct);
    Task MarkReadAsync(Guid conversationId, Guid readerId, CancellationToken ct);

    /// <summary>
    /// How many messages in this conversation are waiting for this reader. The first one is what
    /// the notice is about; the ones after it wait until the thread has been opened.
    /// </summary>
    Task<int> CountUnreadInConversationAsync(Guid conversationId, Guid readerId, CancellationToken ct);
    Task<ChatUnread> GetUnreadAsync(Guid userId, CancellationToken ct);

    /// <summary>True when either of the two has blocked the other: a block stops messages both ways.</summary>
    Task<bool> IsBlockedAsync(Guid one, Guid other, CancellationToken ct);

    Task BlockAsync(Guid blockerId, Guid blockedId, CancellationToken ct);
    Task UnblockAsync(Guid blockerId, Guid blockedId, CancellationToken ct);
    Task<IReadOnlyList<Guid>> BlockedIdsAsync(Guid blockerId, CancellationToken ct);

    /// <summary>
    /// How many messages this sender has written since a moment, optionally only to one person.
    /// The rows are the truth: no counter to drift, and one index answers it.
    /// </summary>
    Task<int> CountSentSinceAsync(Guid senderId, Guid? recipientId, DateTimeOffset since, CancellationToken ct);
}
