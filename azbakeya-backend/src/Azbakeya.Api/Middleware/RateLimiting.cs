using System.Net;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Api.Middleware;

/// <summary>
/// The partition key the rate limiter counts with: one budget per policy, per route and per client.
///
/// The route comes from the endpoint's own pattern rather than the raw path, so /api/auth/login,
/// /API/Auth/Login and /api/auth/login/ all land in the same bucket. The address is the one the
/// forwarded-headers middleware settled on, which is a header only a configured proxy can set.
/// </summary>
public static class RateLimitKeys
{
    public static string For(string policy, HttpContext context) =>
        string.Concat(policy, ":", Route(context), ":", Client(context));

    /// <summary>
    /// The same key, but counting per signed-in person instead of per address, for a budget that
    /// buys something expensive. A signed-out caller falls back to the address.
    /// </summary>
    public static string ForUser(string policy, HttpContext context)
    {
        var user = context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        return string.Concat(policy, ":", Route(context), ":",
            string.IsNullOrEmpty(user) ? Client(context) : "user:" + user);
    }

    private static string Route(HttpContext context)
    {
        var pattern = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText;
        var route = string.IsNullOrWhiteSpace(pattern) ? context.Request.Path.Value : pattern;
        return (route ?? "/").Trim('/').ToLowerInvariant();
    }

    private static string Client(HttpContext context) =>
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
}

/// <summary>
/// Reads the CIDR entries in <c>Proxy:KnownNetworks</c>, so a mistyped network fails at startup
/// instead of silently trusting nobody and leaving every visitor in one bucket.
/// </summary>
public static class ProxyNetworks
{
    public static bool TryParse(string? value, out IPNetwork network)
    {
        network = default;
        if (string.IsNullOrWhiteSpace(value)) return false;

        var parts = value.Trim().Split('/');
        if (parts.Length != 2) return false;
        if (!IPAddress.TryParse(parts[0], out var address)) return false;
        if (!int.TryParse(parts[1], out var prefix)) return false;

        var maxPrefix = address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork ? 32 : 128;
        if (prefix < 0 || prefix > maxPrefix) return false;

        network = new IPNetwork(address, prefix);
        return true;
    }
}
