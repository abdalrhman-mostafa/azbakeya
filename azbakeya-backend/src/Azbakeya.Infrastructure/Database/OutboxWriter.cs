using System.Data;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class OutboxWriter : IOutboxWriter
{
    public Task PublishAsync(IDbConnection db, IDbTransaction? tx, string eventType, string aggregateType,
        Guid? aggregateId, object payload, CancellationToken ct) =>
        db.ExecuteAsync("""
            insert into core.outbox_events (event_type, aggregate_type, aggregate_id, payload)
            values (@eventType, @aggregateType, @aggregateId, @payload::jsonb)
            """, new
        {
            eventType,
            aggregateType,
            aggregateId,
            payload = JsonSerializer.Serialize(payload)
        }, tx);
}

public sealed class NotificationWriter : INotificationWriter
{
    public async Task WriteAsync(IDbConnection db, IDbTransaction? tx, IEnumerable<NotificationMessage> messages,
        CancellationToken ct)
    {
        foreach (var message in messages)
        {
            // Honours the recipient's in-app preference; missing row means defaults, which are on.
            await db.ExecuteAsync("""
                insert into notifications.notifications
                    (recipient_id, type, title_en, title_ar, body_en, body_ar, entity_type, entity_id)
                select @RecipientId, @Type, @TitleEn, @TitleAr, @BodyEn, @BodyAr, @EntityType, @EntityId
                 where coalesce((select in_app_enabled from notifications.preferences where user_id = @RecipientId), true)
                """, message, tx);
        }
    }
}
