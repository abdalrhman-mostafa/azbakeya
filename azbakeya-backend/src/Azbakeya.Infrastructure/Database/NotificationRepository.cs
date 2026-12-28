using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class NotificationRepository : INotificationRepository
{
    private const string Columns = """
        id AS Id, type AS Type, title_en AS TitleEn, title_ar AS TitleAr, body_en AS BodyEn,
        body_ar AS BodyAr, entity_type AS EntityType, entity_id AS EntityId, read_at AS ReadAt,
        created_at AS CreatedAt
        """;

    private readonly IDbConnectionFactory _factory;

    public NotificationRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<(IReadOnlyList<NotificationItem> Items, int Total, int Unread)> ListAsync(
        Guid userId, bool unreadOnly, int page, int pageSize, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var total = await db.ExecuteScalarAsync<int>("""
            select count(*) from notifications.notifications
             where recipient_id = @userId and (not @unreadOnly or read_at is null)
            """, new { userId, unreadOnly });

        var unread = await db.ExecuteScalarAsync<int>(
            "select count(*) from notifications.notifications where recipient_id = @userId and read_at is null",
            new { userId });

        var items = await db.QueryAsync<NotificationItem>($"""
            select {Columns} from notifications.notifications
             where recipient_id = @userId and (not @unreadOnly or read_at is null)
             order by created_at desc
             limit @take offset @skip
            """, new { userId, unreadOnly, take = pageSize, skip = (page - 1) * pageSize });

        return (items.ToList(), total, unread);
    }

    public async Task<bool> MarkReadAsync(Guid userId, Guid notificationId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("""
            update notifications.notifications set read_at = now()
             where id = @notificationId and recipient_id = @userId and read_at is null
            """, new { notificationId, userId }) > 0;
    }

    public async Task<int> MarkAllReadAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("""
            update notifications.notifications set read_at = now()
             where recipient_id = @userId and read_at is null
            """, new { userId });
    }

    public async Task WriteAsync(IReadOnlyList<NotificationMessage> messages, CancellationToken ct)
    {
        if (messages.Count == 0) return;

        using var db = await _factory.OpenAsync(ct);
        foreach (var message in messages)
        {
            // The same statement the transactional writer runs, with its own connection: it honours
            // the recipient's in-app switch, and a missing preferences row means the defaults, which
            // are on.
            await db.ExecuteAsync("""
                insert into notifications.notifications
                    (recipient_id, type, title_en, title_ar, body_en, body_ar, entity_type, entity_id)
                select @RecipientId, @Type, @TitleEn, @TitleAr, @BodyEn, @BodyAr, @EntityType, @EntityId
                 where coalesce((select in_app_enabled from notifications.preferences where user_id = @RecipientId), true)
                """, message);
        }
    }

    public async Task<NotificationPreferences> GetPreferencesAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var prefs = await db.QuerySingleOrDefaultAsync<NotificationPreferences>("""
            select in_app_enabled as InAppEnabled, push_enabled as PushEnabled, email_enabled as EmailEnabled,
                   whatsapp_alerts_enabled as WhatsappAlertsEnabled,
                   new_listing_enabled as NewListingEnabled
              from notifications.preferences where user_id = @userId
            """, new { userId });

        // No row yet means the defaults, which are on for in-app, push, email and new books.
        return prefs ?? new NotificationPreferences(true, true, true, false);
    }

    public async Task<NotificationPreferences> SavePreferencesAsync(Guid userId, NotificationPreferences preferences,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<NotificationPreferences>("""
            insert into notifications.preferences
                (user_id, in_app_enabled, push_enabled, email_enabled, whatsapp_alerts_enabled, new_listing_enabled)
            values (@userId, @InAppEnabled, @PushEnabled, @EmailEnabled, @WhatsappAlertsEnabled, @NewListingEnabled)
            on conflict (user_id) do update
               set in_app_enabled = excluded.in_app_enabled,
                   push_enabled = excluded.push_enabled,
                   email_enabled = excluded.email_enabled,
                   whatsapp_alerts_enabled = excluded.whatsapp_alerts_enabled,
                   new_listing_enabled = excluded.new_listing_enabled
            returning in_app_enabled as InAppEnabled, push_enabled as PushEnabled,
                      email_enabled as EmailEnabled, whatsapp_alerts_enabled as WhatsappAlertsEnabled,
                      new_listing_enabled as NewListingEnabled
            """, new
        {
            userId,
            preferences.InAppEnabled,
            preferences.PushEnabled,
            preferences.EmailEnabled,
            preferences.WhatsappAlertsEnabled,
            preferences.NewListingEnabled
        });
    }

    public async Task<Guid?> SavePushTokenAsync(Guid userId, string platform, string deviceToken, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // The conflict branch only touches a row that is already this user's. Re-pointing a token
        // from one account to another would hand the new account the old one's notifications, and
        // any client that knows the token could do it. A row owned by someone else matches nothing,
        // so nothing is returned and the caller answers 409.
        return await db.QuerySingleOrDefaultAsync<Guid?>("""
            insert into notifications.push_tokens (user_id, platform, device_token)
            values (@userId, @platform, @deviceToken)
            on conflict (device_token) do update
               set platform = excluded.platform, last_active_at = now()
             where notifications.push_tokens.user_id = excluded.user_id
            returning id
            """, new { userId, platform, deviceToken });
    }

    public async Task<IReadOnlyList<PushTokenRecord>> ListPushTokensAsync(Guid userId, string platform,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<PushTokenRecord>("""
            select id as Id, platform as Platform, device_token as DeviceToken
              from notifications.push_tokens
             where user_id = @userId and platform = @platform
             order by last_active_at desc
            """, new { userId, platform });
        return rows.ToList();
    }

    public async Task<bool> DeletePushTokenByIdAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("delete from notifications.push_tokens where id = @id", new { id }) > 0;
    }

    public async Task<bool> DeletePushTokenAsync(Guid userId, string deviceToken, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync(
            "delete from notifications.push_tokens where device_token = @deviceToken and user_id = @userId",
            new { deviceToken, userId }) > 0;
    }
}
