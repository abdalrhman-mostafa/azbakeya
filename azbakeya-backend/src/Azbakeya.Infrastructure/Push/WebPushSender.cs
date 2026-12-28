using System.Net;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Azbakeya.Infrastructure.Push;

/// <summary>
/// Posts one message to one push endpoint, VAPID-signed (RFC 8292) and sealed to the subscription's
/// keys (RFC 8291, aes128gcm). The encryption and the JWT are Lib.Net.Http.WebPush's job, not ours:
/// hand-rolled ECDH + HKDF + AES-GCM is exactly the kind of code that looks right and is not.
///
/// The HttpClient is owned here and shared by every call, which is what makes the TLS connections to
/// FCM, Mozilla and the rest reusable. It has a timeout because a push service that does not answer
/// must not hold a request open.
/// </summary>
public sealed class WebPushSender : IPushSender, IDisposable
{
    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    private readonly HttpClient _http;
    private readonly PushServiceClient _client;
    private readonly PushOptions _options;
    private readonly ILogger<WebPushSender> _logger;
    private int _warnedAboutMissingKeys;

    public WebPushSender(IOptions<PushOptions> options, ILogger<WebPushSender>? logger = null)
    {
        _options = options.Value;
        _logger = logger ?? NullLogger<WebPushSender>.Instance;

        _http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        _client = new PushServiceClient(_http);

        if (_options.HasKeys)
        {
            _client.DefaultAuthentication = new VapidAuthentication(_options.VapidPublicKey, _options.VapidPrivateKey)
            {
                Subject = string.IsNullOrWhiteSpace(_options.VapidSubject)
                    ? "mailto:no-reply@azbakeya.local"
                    : _options.VapidSubject
            };
        }
    }

    public async Task<PushOutcome> SendAsync(PushSubscriptionInfo subscription, PushPayload payload, CancellationToken ct)
    {
        if (!_options.HasKeys)
        {
            // Once per process, not once per message: a deployment without keys is a deployment that
            // has not turned push on, and that is a decision rather than an error to log loudly.
            if (Interlocked.Exchange(ref _warnedAboutMissingKeys, 1) == 0)
                _logger.LogInformation(
                    "Push is not configured (Push__VapidPublicKey / Push__VapidPrivateKey are empty); " +
                    "notifications are written and no push is sent.");
            return PushOutcome.Failed;
        }

        // camelCase, because the service worker reads data.title / data.body / data.url / data.tag.
        // The serializer's default is the C# property names, and PascalCase keys meant every push
        // fell back to the generic "something new is waiting" text and the notifications page link.
        var message = new PushMessage(JsonSerializer.Serialize(payload, WebJson))
        {
            TimeToLive = _options.TimeToLiveSeconds,
            Urgency = PushMessageUrgency.Normal
        };

        // A tag collapses: the service worker replaces an earlier notification with the same one
        // instead of stacking a second. RFC 8030 caps it at 32 base64url characters.
        if (!string.IsNullOrEmpty(payload.Tag) && payload.Tag.Length <= 32) message.Topic = payload.Tag;

        try
        {
            // The library wants its own subscription shape; this is the same three strings the
            // browser handed us, put where it can read them.
            var target = new Lib.Net.Http.WebPush.PushSubscription
            {
                Endpoint = subscription.Endpoint,
                Keys = new Dictionary<string, string>
                {
                    ["p256dh"] = subscription.P256dh,
                    ["auth"] = subscription.Auth
                }
            };

            await _client.RequestPushMessageDeliveryAsync(target, message, ct);
            return PushOutcome.Sent;
        }
        catch (PushServiceClientException ex) when (ex.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
        {
            // The browser unsubscribed, was cleared, or the subscription expired. The row is dead
            // weight: the caller deletes it.
            return PushOutcome.Gone;
        }
        catch (PushServiceClientException ex)
        {
            // 400/401/403 here is almost always a VAPID mismatch (a key pair that does not match, or
            // a subscription made with another public key) or a payload the endpoint refused. The
            // body never carries anything about the reader, so the status is the whole diagnosis.
            _logger.LogWarning("Push to {Host} was refused ({Status}): {Reply}",
                HostOf(subscription.Endpoint), (int)ex.StatusCode,
                ex.Body is { Length: > 0 } body ? body[..Math.Min(body.Length, 200)] : "no reply body");
            return PushOutcome.Failed;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogWarning(ex, "Push to {Host} did not complete.", HostOf(subscription.Endpoint));
            return PushOutcome.Failed;
        }
    }

    private static string HostOf(string endpoint) =>
        Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) ? uri.Host : "the push service";

    public void Dispose() => _http.Dispose();
}
