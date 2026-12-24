using System.Text.Json;
using Azbakeya.Application.Abstractions;

namespace Azbakeya.Infrastructure.Push;

/// <summary>
/// A browser's PushSubscription, as the browser serialises it with toJSON():
/// { "endpoint": "https://fcm.googleapis.com/…", "keys": { "p256dh": "…", "auth": "…" } }.
///
/// That JSON is what the site stores in notifications.push_tokens.device_token for platform WEB,
/// which is why the table needed no new column: a token is a token. A native app's FCM/APNs token is
/// a bare string and does not parse here, which is the right answer: this sender speaks Web Push.
/// </summary>
public static class PushSubscription
{
    public static PushSubscriptionInfo? TryParse(string? deviceToken)
    {
        if (string.IsNullOrWhiteSpace(deviceToken) || deviceToken.Length > 4096) return null;
        if (deviceToken[0] != '{') return null;

        try
        {
            using var document = JsonDocument.Parse(deviceToken);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;

            var endpoint = root.TryGetProperty("endpoint", out var e) ? e.GetString() : null;
            if (string.IsNullOrWhiteSpace(endpoint)) return null;
            if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
                return null;

            if (!root.TryGetProperty("keys", out var keys) || keys.ValueKind != JsonValueKind.Object) return null;
            var p256dh = keys.TryGetProperty("p256dh", out var p) ? p.GetString() : null;
            var auth = keys.TryGetProperty("auth", out var a) ? a.GetString() : null;
            if (string.IsNullOrWhiteSpace(p256dh) || string.IsNullOrWhiteSpace(auth)) return null;

            return new PushSubscriptionInfo(endpoint, p256dh, auth);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
