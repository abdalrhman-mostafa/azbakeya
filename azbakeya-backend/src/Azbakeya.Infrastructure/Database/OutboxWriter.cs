using System.Data;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class OutboxWriter : IOutboxWriter
{
    private readonly IDbConnectionFactory _factory;

    public OutboxWriter(IDbConnectionFactory factory) => _factory = factory;

    public async Task PublishAsync(string eventType, string aggregateType, Guid? aggregateId, object payload,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await PublishAsync(db, null, eventType, aggregateType, aggregateId, payload, ct);
    }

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

    public async Task WriteOrRefreshAsync(IDbConnection db, IDbTransaction? tx, NotificationMessage message,
        CancellationToken ct)
    {
        // Refresh the unread row this thing already has, if it has one. The caller is inside the
        // transaction that produced the event, and for a conversation that transaction already
        // holds the conversation row, so two messages arriving at once cannot both miss here and
        // both insert.
        var refreshed = await db.ExecuteAsync("""
            update notifications.notifications
               set created_at = now(), body_en = @BodyEn, body_ar = @BodyAr
             where recipient_id = @RecipientId
               and type = @Type
               and entity_id is not distinct from @EntityId
               and read_at is null
               and coalesce((select in_app_enabled from notifications.preferences where user_id = @RecipientId), true)
            """, message, tx);

        if (refreshed > 0) return;

        await WriteAsync(db, tx, new[] { message }, ct);
    }
}
