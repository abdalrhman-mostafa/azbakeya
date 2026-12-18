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
}

public sealed record NotificationMessage(
    Guid RecipientId, string Type, string TitleEn, string TitleAr, string BodyEn, string BodyAr,
    string? EntityType, Guid? EntityId);

public interface INotificationWriter
{
    Task WriteAsync(IDbConnection db, IDbTransaction? tx, IEnumerable<NotificationMessage> messages, CancellationToken ct);
}
