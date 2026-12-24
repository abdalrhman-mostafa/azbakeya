namespace Azbakeya.Infrastructure.Push;

/// <summary>
/// Everything the push layer reads from configuration. The VAPID pair is the only secret, and it has
/// no default: with no keys configured nothing is sent and the site behaves exactly as it did before
/// push existed.
///
/// Environment variables, which is how a deployment sets these:
///   Push__VapidSubject     a mailto: or https: address identifying whoever runs the site (RFC 8292)
///   Push__VapidPublicKey   the public half of the VAPID pair, base64url
///   Push__VapidPrivateKey  the private half, base64url. Secret: never committed.
///   Push__SiteUrl          where a notification's link points, e.g. https://azbakeya.com
/// The frontend needs the same public key as VAPID_PUBLIC_KEY, because the browser subscribes with it.
/// </summary>
public sealed class PushOptions
{
    public string VapidSubject { get; init; } = "";
    public string VapidPublicKey { get; init; } = "";
    public string VapidPrivateKey { get; init; } = "";

    /// <summary>Where a notification's link points: the site, not the API.</summary>
    public string SiteUrl { get; init; } = "http://localhost:3000";

    /// <summary>
    /// How long the push service may hold a message for a device that is offline. A message
    /// notification is worth waiting a few hours for; an exchange proposal is worth a day.
    /// </summary>
    public int TimeToLiveSeconds { get; init; } = 12 * 60 * 60;

    /// <summary>False when no VAPID pair is configured, which is the state of a fresh checkout.</summary>
    public bool HasKeys =>
        !string.IsNullOrWhiteSpace(VapidPublicKey) && !string.IsNullOrWhiteSpace(VapidPrivateKey);
}
