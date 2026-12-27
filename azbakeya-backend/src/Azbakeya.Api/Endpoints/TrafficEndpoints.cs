using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Dapper;
using Microsoft.AspNetCore.Mvc;

namespace Azbakeya.Api.Endpoints;

/// <summary>
/// The two routes behind the admin's live traffic page.
///
/// Recording happens on the server, from the Next server's own middleware, not from a script in the
/// browser: an ad blocker deletes a browser script and the visit then never happened, which is
/// exactly how a site talks itself into thinking it has no readers. The cost of doing it this way is
/// one fire-and-forget request per page view, sent after the page is already on its way.
///
/// Nothing personal is stored. A path, a time, an anonymous session uuid, the referrer's host and
/// mobile-or-desktop. No address, no account, no full referrer.
/// </summary>
public static class TrafficEndpoints
{
    /// <summary>Anything that is not a reader. Cheap on purpose: a browser's UA is not a puzzle.</summary>
    private static readonly string[] BotWords =
    {
        "bot", "crawl", "spider", "slurp", "preview", "headless", "phantom", "curl", "wget",
        "python-requests", "httpclient", "monitor", "uptime", "facebookexternalhit", "whatsapp",
        "telegram", "discord", "slack", "lighthouse", "pingdom", "googlebot", "bingbot", "yandex"
    };

    public static IEndpointRouteBuilder MapTrafficEndpoints(this IEndpointRouteBuilder app)
    {
        // Called by the Next server, not by a browser. Anonymous, because a visitor is anonymous by
        // definition; bounded by the rate limiter so a loop cannot fill the table.
        app.MapPost("/api/traffic/hit", async (TrafficHit hit, HttpContext http, IDbConnectionFactory db,
            CancellationToken ct) =>
        {
            var agent = http.Request.Headers.UserAgent.ToString();
            if (IsBot(agent)) return Results.NoContent();

            var path = Normalize(hit.Path);
            if (path is null) return Results.NoContent();

            Guid? session = Guid.TryParse(hit.Session, out var parsed) ? parsed : null;
            var referrer = ReferrerHost(hit.Referrer);
            var device = DeviceOf(agent);

            try
            {
                using var connection = await db.OpenAsync(ct);
                await connection.ExecuteAsync("""
                    insert into core.page_views (path, session_id, referrer_host, device)
                    values (@path, @session, @referrer, @device)
                    """, new { path, session, referrer, device });
            }
            catch
            {
                // A visit that cannot be counted is not a visit worth failing over.
            }

            return Results.NoContent();
        }).AllowAnonymous().RequireRateLimiting("traffic").WithName("RecordPageView");

        // The admin's live view. Behind the admin role like the rest of the console.
        app.MapGet("/api/admin/traffic/live", async (IDbConnectionFactory db, CancellationToken ct) =>
        {
            using var connection = await db.OpenAsync(ct);

            // "Today" is today in Cairo, not in UTC: the person reading this lives there, and a day
            // that turns over at two in the morning is a day that lies about the morning.
            const string cairoToday = "(date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')";

            var online = await connection.ExecuteScalarAsync<int>(
                "select count(distinct session_id)::int from core.page_views where viewed_at > now() - interval '5 minutes'");

            var visitors = await connection.ExecuteScalarAsync<int>(
                $"select count(distinct session_id)::int from core.page_views where viewed_at >= {cairoToday}");

            var views = await connection.ExecuteScalarAsync<int>(
                $"select count(*)::int from core.page_views where viewed_at >= {cairoToday}");

            var topPages = await connection.QueryAsync<PageCount>($"""
                select path, count(*)::int as views, count(distinct session_id)::int as visitors
                  from core.page_views where viewed_at >= {cairoToday}
                 group by path order by views desc limit 8
                """);

            var referrers = await connection.QueryAsync<ReferrerCount>($"""
                select coalesce(referrer_host, 'direct') as host, count(*)::int as views
                  from core.page_views where viewed_at >= {cairoToday}
                 group by 1 order by views desc limit 8
                """);

            var devices = await connection.QueryAsync<DeviceCount>($"""
                select device, count(*)::int as views
                  from core.page_views where viewed_at >= {cairoToday}
                 group by device order by views desc
                """);

            var lastHour = await connection.ExecuteScalarAsync<int>(
                "select count(*)::int from core.page_views where viewed_at > now() - interval '1 hour'");

            var since = await connection.ExecuteScalarAsync<DateTimeOffset?>(
                "select min(viewed_at) from core.page_views");

            return Results.Ok(new
            {
                onlineLast5Minutes = online,
                visitorsToday = visitors,
                viewsToday = views,
                viewsLastHour = lastHour,
                topPages,
                referrers,
                devices,
                countingSince = since
            });
        }).RequireAuthorization(Policies.Admin).WithName("AdminLiveTraffic");

        return app;
    }

    public sealed record TrafficHit(string? Path, string? Referrer, string? Session, string? Device);
    public sealed record PageCount(string Path, int Views, int Visitors);
    public sealed record ReferrerCount(string Host, int Views);
    public sealed record DeviceCount(string Device, int Views);

    private static bool IsBot(string agent)
    {
        if (string.IsNullOrWhiteSpace(agent)) return true;
        return BotWords.Any(word => agent.Contains(word, StringComparison.OrdinalIgnoreCase));
    }

    private static string? Normalize(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        var cut = path.Split('?', '#')[0].Trim();
        if (!cut.StartsWith('/')) return null;
        if (cut.Length > 200) cut = cut[..200];
        return cut;
    }

    private static string? ReferrerHost(string? referrer)
    {
        if (string.IsNullOrWhiteSpace(referrer)) return null;
        var value = referrer.Trim();
        // A host, not a URL: the path somebody came from is their business.
        if (!value.Contains("://")) value = "https://" + value;
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri)) return null;
        var host = uri.Host.ToLowerInvariant();
        if (host is "azbakeya.com" or "www.azbakeya.com" or "localhost" or "127.0.0.1") return null;
        return host.Length > 120 ? host[..120] : host;
    }

    private static string DeviceOf(string agent)
    {
        foreach (var word in new[] { "Mobi", "Android", "iPhone", "iPod", "iPad" })
            if (agent.Contains(word, StringComparison.OrdinalIgnoreCase)) return "mobile";
        return "desktop";
    }
}
