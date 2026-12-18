namespace Azbakeya.Application.Abstractions;

public sealed record NotificationItem(
    Guid Id, string Type, string TitleEn, string TitleAr, string BodyEn, string BodyAr,
    string? EntityType, Guid? EntityId, DateTimeOffset? ReadAt, DateTimeOffset CreatedAt);

public sealed record NotificationPreferences(
    bool InAppEnabled, bool PushEnabled, bool EmailEnabled, bool WhatsappAlertsEnabled);

public interface INotificationRepository
{
    Task<(IReadOnlyList<NotificationItem> Items, int Total, int Unread)> ListAsync(Guid userId, bool unreadOnly,
        int page, int pageSize, CancellationToken ct);
    Task<bool> MarkReadAsync(Guid userId, Guid notificationId, CancellationToken ct);
    Task<int> MarkAllReadAsync(Guid userId, CancellationToken ct);
    Task<NotificationPreferences> GetPreferencesAsync(Guid userId, CancellationToken ct);
    Task<NotificationPreferences> SavePreferencesAsync(Guid userId, NotificationPreferences preferences, CancellationToken ct);
    /// <summary>
    /// Registers a device for this user. Null when the token already belongs to another account: a
    /// token that could be re-pointed would let anyone who knows it take over someone's notifications.
    /// </summary>
    Task<Guid?> SavePushTokenAsync(Guid userId, string platform, string deviceToken, CancellationToken ct);
    Task<bool> DeletePushTokenAsync(Guid userId, string deviceToken, CancellationToken ct);
}
