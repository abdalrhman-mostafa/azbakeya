using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Notifications;

public sealed record SavePreferencesRequest(bool InAppEnabled, bool PushEnabled, bool EmailEnabled, bool WhatsappAlertsEnabled,
    // A reader whose site is older than this switch sends the four fields it knows, and the missing
    // one must not be read as "off": the default is on, which is what a follow already means.
    bool? NewListingEnabled = null);

public sealed record PushTokenRequest(string? Platform, string? DeviceToken);

public static class NotificationEndpoints
{
    private static readonly string[] Platforms = { "WEB", "ANDROID", "IOS" };

    public static IEndpointRouteBuilder MapNotificationEndpoints(this IEndpointRouteBuilder app)
    {
        var notifications = app.MapGroup("/api/notifications").WithTags("Notifications").RequireAuthorization();

        notifications.MapGet("", async (HttpContext http, INotificationRepository repo, bool? unreadOnly,
            int? page, int? pageSize, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var p = Math.Max(page ?? 1, 1);
            var size = Math.Clamp(pageSize ?? 20, 1, 100);

            var (items, total, unread) = await repo.ListAsync(userId, unreadOnly ?? false, p, size, ct);
            return Results.Ok(new { items, page = p, pageSize = size, total, unread });
        }).WithName("ListNotifications");

        notifications.MapPost("/{id:guid}/read", async (Guid id, HttpContext http, INotificationRepository repo,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            return await repo.MarkReadAsync(userId, id, ct) ? Results.NoContent() : Results.NotFound();
        }).WithName("MarkNotificationRead");

        notifications.MapPost("/read-all", async (HttpContext http, INotificationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var marked = await repo.MarkAllReadAsync(userId, ct);
            return Results.Ok(new { markedRead = marked });
        }).WithName("MarkAllNotificationsRead");

        notifications.MapGet("/preferences", async (HttpContext http, INotificationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            return Results.Ok(new { preferences = await repo.GetPreferencesAsync(userId, ct) });
        }).WithName("GetNotificationPreferences");

        notifications.MapPut("/preferences", async (SavePreferencesRequest request, HttpContext http,
            INotificationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            // A page built before the new-book switch existed sends the four fields it knows. Reading
            // the stored row for the fifth is what keeps that save from turning a reader's "off"
            // back on; a missing row means the defaults, which is what GetPreferencesAsync answers.
            var current = await repo.GetPreferencesAsync(userId, ct);
            var saved = await repo.SavePreferencesAsync(userId, new NotificationPreferences(
                request.InAppEnabled, request.PushEnabled, request.EmailEnabled, request.WhatsappAlertsEnabled,
                request.NewListingEnabled ?? current.NewListingEnabled), ct);
            return Results.Ok(new { preferences = saved });
        }).WithName("SaveNotificationPreferences");

        notifications.MapPost("/push-tokens", async (PushTokenRequest request, HttpContext http,
            INotificationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var platform = request.Platform?.ToUpperInvariant();
            if (platform is null || !Platforms.Contains(platform))
                return Results.ValidationProblem(Problem("platform", "Platform must be WEB, ANDROID or IOS."));
            if (string.IsNullOrWhiteSpace(request.DeviceToken) || request.DeviceToken.Length < 8)
                return Results.ValidationProblem(Problem("deviceToken", "Enter a valid device token."));

            var id = await repo.SavePushTokenAsync(userId, platform, request.DeviceToken.Trim(), ct);
            if (id is null)
                return Results.Problem(
                    "This device is already registered to another account. Sign out of it there first.",
                    statusCode: 409);

            return Results.Ok(new { id });
        }).WithName("SavePushToken");

        // {**token} rather than {token}: a web push subscription is a JSON document, so the token
        // contains slashes from its endpoint URL, and a plain route parameter stops matching at the
        // first one. The catch-all keeps the same URL for a token without slashes.
        notifications.MapDelete("/push-tokens/{**token}", async (string token, HttpContext http,
            INotificationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(token) || token.Length > 4096) return Results.NotFound();

            // A web push subscription is JSON whose endpoint URL is full of slashes, and a client
            // that percent-encodes it (encodeURIComponent) hands us a token the catch-all route
            // keeps escaped - so it never matched the row it had just created, and turning push off
            // left the device subscribed. Try the token as it arrived, then unescaped: one of the
            // two is the string the client posted.
            if (await repo.DeletePushTokenAsync(userId, token, ct)) return Results.NoContent();

            // A malformed escape is not a server fault: it cannot be a stored token, so it gets the
            // same answer as any token this account does not have.
            string unescaped;
            try
            {
                unescaped = Uri.UnescapeDataString(token);
            }
            catch (UriFormatException)
            {
                return Results.NotFound();
            }

            if (unescaped != token && await repo.DeletePushTokenAsync(userId, unescaped, ct))
                return Results.NoContent();
            return Results.NotFound();
        }).WithName("DeletePushToken");

        return app;
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
