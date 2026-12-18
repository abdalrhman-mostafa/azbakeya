using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Moderation;

public sealed record ReportListingRequest(Guid ListingId, string? Reason, string? Details);

public sealed record ReviewReportRequest(bool Valid, string? Reason);

public sealed record AdminReasonRequest(string? Reason);

public static class ModerationEndpoints
{
    private static readonly string[] ReportReasons =
        { "PIRATED_COPY", "FAKE_PRICE", "ALREADY_SOLD", "SPAM", "INAPPROPRIATE" };

    public static IEndpointRouteBuilder MapModerationEndpoints(this IEndpointRouteBuilder app)
    {
        var moderation = app.MapGroup("/api/moderation").WithTags("Moderation").RequireAuthorization();

        moderation.MapPost("/reports", async (ReportListingRequest request, HttpContext http,
            IModerationRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            if (request.Reason is null || !ReportReasons.Contains(request.Reason))
                return Results.ValidationProblem(Problem("reason",
                    "Reason must be PIRATED_COPY, FAKE_PRICE, ALREADY_SOLD, SPAM or INAPPROPRIATE."));

            var listing = await listings.GetByIdAsync(request.ListingId, ct);
            if (listing is null) return Results.NotFound();
            if (listing.SellerId == userId)
                return Results.ValidationProblem(Problem("listingId", "You cannot report your own listing."));

            var (created, report) = await repo.CreateReportAsync(request.ListingId, userId, request.Reason,
                request.Details, ct);
            if (!created) return Results.Problem("You have already reported this listing.", statusCode: 409);

            return Results.Created($"/api/moderation/reports/{report!.Id}", new { report });
        }).WithName("ReportListing");

        var admin = moderation.MapGroup("/admin").RequireAuthorization("Admin");

        admin.MapGet("/reports", async (string? status, IModerationRepository repo, CancellationToken ct) =>
        {
            var filter = string.IsNullOrWhiteSpace(status) ? "OPEN" : status.ToUpperInvariant();
            if (filter is not ("OPEN" or "REVIEWED_VALID" or "DISMISSED" or "ALL"))
                return Results.ValidationProblem(Problem("status", "Unknown report status."));

            var items = await repo.ListReportsAsync(filter == "ALL" ? null : filter, 200, ct);
            return Results.Ok(new { items });
        }).WithName("ListReports");

        admin.MapPost("/reports/{id:guid}/review", async (Guid id, ReviewReportRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = string.IsNullOrWhiteSpace(request.Reason) ? "Reviewed by moderator." : request.Reason.Trim();

            var reviewed = await repo.ReviewReportAsync(id, adminId, request.Valid, reason, ct);
            if (!reviewed) return Results.Problem("This report is not open or does not exist.", statusCode: 409);

            return Results.Ok(new { reportId = id, status = request.Valid ? "REVIEWED_VALID" : "DISMISSED" });
        }).WithName("ReviewReport");

        admin.MapPost("/listings/{id:guid}/hide", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = Reason(request.Reason);

            var hidden = await repo.SetListingStatusAsync(id, adminId, null, "HIDE_LISTING", reason, true, ct);
            return hidden ? Results.NoContent() : Results.NotFound();
        }).WithName("HideListing");

        admin.MapPost("/listings/{id:guid}/restore", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = Reason(request.Reason);

            var restored = await repo.SetListingStatusAsync(id, adminId, null, "RESTORE_LISTING", reason, false, ct);
            return restored ? Results.NoContent() : Results.NotFound();
        }).WithName("RestoreListing");

        admin.MapPost("/users/{id:guid}/suspend", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var suspended = await repo.SetUserStatusAsync(id, adminId, "SUSPEND_USER", "SUSPENDED",
                Reason(request.Reason), ct);
            return suspended ? Results.NoContent() : Results.NotFound();
        }).WithName("SuspendUser");

        admin.MapPost("/users/{id:guid}/ban", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var banned = await repo.SetUserStatusAsync(id, adminId, "BAN_USER", "BANNED", Reason(request.Reason), ct);
            return banned ? Results.NoContent() : Results.NotFound();
        }).WithName("BanUser");

        return app;
    }

    private static string Reason(string? reason) =>
        string.IsNullOrWhiteSpace(reason) ? "Moderation action." : reason.Trim();

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
