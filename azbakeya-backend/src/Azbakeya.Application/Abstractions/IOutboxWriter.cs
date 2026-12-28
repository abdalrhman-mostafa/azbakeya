using System.Data;

namespace Azbakeya.Application.Abstractions;

public interface IOutboxWriter
{
    /// <summary>
    /// Records an event inside the caller's transaction, so the event and the state change it
    /// describes are committed together or not at all.
    /// </summary>
    Task PublishAsync(IDbConnection db, IDbTransaction? tx, string eventType, string aggregateType,
        Guid? aggregateId, object payload, CancellationToken ct);

    /// <summary>
    /// The same record, for a caller whose change is already committed and has no transaction of
    /// its own to join: the event is written on its own connection. It is one small insert, which
    /// is why it can happen inside a request that must not wait for what the event leads to.
    /// </summary>
    Task PublishAsync(string eventType, string aggregateType, Guid? aggregateId, object payload,
        CancellationToken ct);
}

public sealed record NotificationMessage(
    Guid RecipientId, string Type, string TitleEn, string TitleAr, string BodyEn, string BodyAr,
    string? EntityType, Guid? EntityId);

public interface INotificationWriter
{
    Task WriteAsync(IDbConnection db, IDbTransaction? tx, IEnumerable<NotificationMessage> messages, CancellationToken ct);

    /// <summary>
    /// One unread row per thing, refreshed instead of appended: a conversation that produces ten
    /// messages leaves one unread notification, not ten. Falls back to an insert when there is
    /// nothing unread to refresh, and honours the recipient's in-app preference either way.
    /// </summary>
    Task WriteOrRefreshAsync(IDbConnection db, IDbTransaction? tx, NotificationMessage message, CancellationToken ct);
}
