namespace Azbakeya.Application.Abstractions;

/// <summary>
/// A thread as the inbox lists it. `ListingId` and `ListingTitle` are null for a direct thread: one
/// that a shop or an admin started with a person, with no book behind it.
/// </summary>
public sealed record ConversationSummary(
    Guid Id, Guid? ListingId, string? ListingTitle, Guid BuyerId, Guid SellerId,
    Guid CounterpartId, string? CounterpartName, int Unread, DateTimeOffset LastMessageAt,
    DateTimeOffset CreatedAt);

public sealed record ChatMessage(
    Guid Id, Guid ConversationId, Guid SenderId, string MessageType, string? Body,
    DateTimeOffset? ReadAt, DateTimeOffset CreatedAt, string? Payload = null);

public sealed record ConversationRecord(Guid Id, Guid? ListingId, Guid BuyerId, Guid SellerId);

/// <summary>
/// How much is waiting for one person: threads with something unread, and the messages in them.
/// The nav badge counts messages; the thread list already knows which thread is which.
/// </summary>
public sealed record ChatUnread(int Conversations, int Messages)
{
    public static readonly ChatUnread None = new(0, 0);
}

/// <summary>
/// A request a buyer has sent, as the "my requests" list shows it: the thread, the shop, when, the
/// books by name and price, and the last thing that shop said in the same thread.
/// </summary>
public sealed record SentRequest(
    Guid MessageId, Guid ConversationId, Guid SellerId, string? SellerName,
    DateTimeOffset SentAt, string Payload, string? LastMessage, DateTimeOffset? LastMessageAt,
    Guid? LastSenderId);

public interface IChatRepository
{
    Task<ConversationRecord?> GetConversationAsync(Guid id, CancellationToken ct);
    Task<ConversationRecord> GetOrCreateConversationAsync(Guid listingId, Guid buyerId, Guid sellerId, CancellationToken ct);

    /// <summary>
    /// The thread between two people that is not about a book: the caller and whoever they wrote to,
    /// in either direction. One per pair, whichever side started it.
    /// </summary>
    Task<ConversationRecord> GetOrCreateDirectConversationAsync(Guid one, Guid other, CancellationToken ct);
    Task<IReadOnlyList<ConversationSummary>> ListConversationsAsync(Guid userId, CancellationToken ct);
    Task<IReadOnlyList<ChatMessage>> GetMessagesAsync(Guid conversationId, DateTimeOffset? before, int limit, CancellationToken ct);
    /// <summary>
    /// One message. `payload` is set only for a request for several books, and carries the same books
    /// as data that the body carries as words; nothing else uses it.
    /// </summary>
    Task<ChatMessage> AddMessageAsync(Guid conversationId, Guid senderId, Guid recipientId, string body,
        CancellationToken ct, string? payload = null);

    /// <summary>
    /// Every request this buyer has sent, newest first: the thread it opened, the shop, when it went,
    /// the books it named and what that shop said last.
    /// </summary>
    Task<IReadOnlyList<SentRequest>> ListSentRequestsAsync(Guid buyerId, int limit, CancellationToken ct);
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
