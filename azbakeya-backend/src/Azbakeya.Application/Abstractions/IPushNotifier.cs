namespace Azbakeya.Application.Abstractions;

/// <summary>
/// One thing worth putting on the device someone carries, next to the row the bell already gets.
///
/// Both languages travel together because the reader's own account decides which one they see, and
/// the notifier is what reads that. <see cref="Path"/> is a site path without a language prefix
/// ("/messages?c=…"): the notifier adds the prefix the reader's language lives under.
/// </summary>
public sealed record PushNotice(
    Guid RecipientId,
    string TitleEn,
    string TitleAr,
    string BodyEn,
    string BodyAr,
    string Path,
    string? Tag = null);

/// <summary>A browser's push subscription: where to post, and the two keys the payload is sealed to.</summary>
public sealed record PushSubscriptionInfo(string Endpoint, string P256dh, string Auth);

/// <summary>What the service worker shows. Every field is chosen by the server, none by the device.</summary>
public sealed record PushPayload(string Title, string Body, string Url, string? Tag = null);

public enum PushOutcome
{
    /// <summary>The push service took it.</summary>
    Sent,

    /// <summary>The subscription is dead (404/410): the browser is gone or was uninstalled.</summary>
    Gone,

    /// <summary>Anything else: a bad key, a push service that is down, a timeout. Not retried.</summary>
    Failed
}

/// <summary>
/// Posts one encrypted, VAPID-signed message to one push endpoint.
/// </summary>
public interface IPushSender
{
    Task<PushOutcome> SendAsync(PushSubscriptionInfo subscription, PushPayload payload, CancellationToken ct);
}

/// <summary>
/// The courtesy that follows a notification row: if the recipient wants push and has a browser
/// subscribed, the same thing also lands on their device.
///
/// Like an email notice it never fails the action that caused it, it is read from the person's own
/// switch every time rather than cached, and it is called after the transaction has committed.
/// </summary>
public interface IPushNotifier
{
    Task NotifyAsync(PushNotice notice, CancellationToken ct);
}
