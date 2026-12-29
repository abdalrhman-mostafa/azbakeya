namespace Azbakeya.Application.Abstractions;

public sealed record NotificationItem(
    Guid Id, string Type, string TitleEn, string TitleAr, string BodyEn, string BodyAr,
    string? EntityType, Guid? EntityId, DateTimeOffset? ReadAt, DateTimeOffset CreatedAt);

public sealed record NotificationPreferences(
    bool InAppEnabled, bool PushEnabled, bool EmailEnabled, bool WhatsappAlertsEnabled,
    // Its own switch: following a shop is what asks for a new-book notice, and this is the one
    // place to say "the bell, yes; every book a shop adds, no".
    bool NewListingEnabled = true);

/// <summary>
/// One registered device. <see cref="DeviceToken"/> is the browser's serialised PushSubscription
/// for platform WEB, and a bare FCM/APNs token for the native platforms.
/// </summary>
public sealed record PushTokenRecord(Guid Id, string Platform, string DeviceToken);

public interface INotificationRepository
{
    Task<(IReadOnlyList<NotificationItem> Items, int Total, int Unread)> ListAsync(Guid userId, bool unreadOnly,
        int page, int pageSize, CancellationToken ct);
    Task<bool> MarkReadAsync(Guid userId, Guid notificationId, CancellationToken ct);
    Task<int> MarkAllReadAsync(Guid userId, CancellationToken ct);
    /// <summary>
    /// Writes notification rows outside a caller's transaction, for a notice that is not part of a
    /// state change of the recipient's own (an alert to every administrator, say). Honours each
    /// recipient's in-app switch, the same way the transactional writer does.
    /// </summary>
    Task WriteAsync(IReadOnlyList<NotificationMessage> messages, CancellationToken ct);

    Task<NotificationPreferences> GetPreferencesAsync(Guid userId, CancellationToken ct);
    Task<NotificationPreferences> SavePreferencesAsync(Guid userId, NotificationPreferences preferences, CancellationToken ct);
    /// <summary>
    /// Registers a device for this user. Null when the token already belongs to another account: a
    /// token that could be re-pointed would let anyone who knows it take over someone's notifications.
    /// </summary>
    Task<Guid?> SavePushTokenAsync(Guid userId, string platform, string deviceToken, CancellationToken ct);
    Task<bool> DeletePushTokenAsync(Guid userId, string deviceToken, CancellationToken ct);

    /// <summary>Every device this user registered on one platform. Read by the push sender.</summary>
    Task<IReadOnlyList<PushTokenRecord>> ListPushTokensAsync(Guid userId, string platform, CancellationToken ct);

    /// <summary>
    /// Removes one row by id, without asking whose it is: only the push sender calls this, and only
    /// for a row it has just read for that recipient, when the push service said the subscription is
    /// gone.
    /// </summary>
    Task<bool> DeletePushTokenByIdAsync(Guid id, CancellationToken ct);
}
