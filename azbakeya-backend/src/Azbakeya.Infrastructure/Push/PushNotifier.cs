using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Azbakeya.Infrastructure.Push;

/// <summary>
/// Turns one notification into pushes on every browser the recipient has subscribed.
///
/// The rules are the ones the email notices already follow, plus one the email notices do not have
/// to think about. The reader's own push switch decides, read fresh for every notice: someone who
/// turns push off expects the next one to respect it, not the one after a restart. Push is its own
/// switch, independent of in-app: wanting a push and no list is a real preference and gets a push.
/// A notice never fails the action that caused it, because the action has already happened and a
/// push is a courtesy. And a subscription the push service says is gone is deleted, so a browser
/// that was cleared does not cost a request for ever.
/// </summary>
public sealed class PushNotifier : IPushNotifier
{
    /// <summary>The only platform this sender speaks: a native FCM/APNs token has no endpoint to post to.</summary>
    private const string WebPlatform = "WEB";

    private readonly INotificationRepository _notifications;
    private readonly IUserRepository _users;
    private readonly IPushSender _sender;
    private readonly PushOptions _options;
    private readonly ILogger<PushNotifier> _logger;

    public PushNotifier(INotificationRepository notifications, IUserRepository users, IPushSender sender,
        IOptions<PushOptions> options, ILogger<PushNotifier>? logger = null)
    {
        _notifications = notifications;
        _users = users;
        _sender = sender;
        _options = options.Value;
        _logger = logger ?? NullLogger<PushNotifier>.Instance;
    }

    public async Task NotifyAsync(PushNotice notice, CancellationToken ct)
    {
        try
        {
            var preferences = await _notifications.GetPreferencesAsync(notice.RecipientId, ct);
            if (!preferences.PushEnabled) return;

            var tokens = await _notifications.ListPushTokensAsync(notice.RecipientId, WebPlatform, ct);
            if (tokens.Count == 0) return;

            // The account's own language picks the words and the path prefix. Arabic owns the bare
            // paths and English lives under /en, which is the frontend's own rule.
            var user = await _users.FindByIdAsync(notice.RecipientId, ct);
            var arabic = string.Equals(user?.PreferredLanguage, "ar", StringComparison.OrdinalIgnoreCase);
            var payload = new PushPayload(
                arabic ? notice.TitleAr : notice.TitleEn,
                arabic ? notice.BodyAr : notice.BodyEn,
                LinkTo(arabic, notice.Path),
                notice.Tag);

            foreach (var token in tokens)
            {
                var subscription = PushSubscription.TryParse(token.DeviceToken);
                if (subscription is null)
                {
                    // A native token registered through the same endpoint. Not an error, and not
                    // something to delete: the app that owns it may be next.
                    continue;
                }

                var outcome = await _sender.SendAsync(subscription, payload, ct);
                if (outcome == PushOutcome.Gone)
                {
                    await _notifications.DeletePushTokenByIdAsync(token.Id, ct);
                    _logger.LogInformation("Dropped a push subscription for {UserId}: the push service says it is gone.",
                        notice.RecipientId);
                }
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // The row is written and the message is sent; a push that cannot be built or delivered
            // is a courtesy that did not happen, never a reason to fail the request or to undo work.
            _logger.LogWarning(ex, "A push for {UserId} was not sent.", notice.RecipientId);
        }
    }

    private string LinkTo(bool arabic, string path)
    {
        var site = string.IsNullOrWhiteSpace(_options.SiteUrl) ? "" : _options.SiteUrl.TrimEnd('/');
        var clean = path.StartsWith('/') ? path : "/" + path;
        return arabic ? site + clean : site + "/en" + clean;
    }
}
