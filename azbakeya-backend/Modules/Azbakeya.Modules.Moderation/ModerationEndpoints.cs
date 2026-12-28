using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Moderation;

public sealed record ReportListingRequest(Guid ListingId, string? Reason, string? Details);

public sealed record ReviewReportRequest(bool Valid, string? Reason);

public sealed record AdminReasonRequest(string? Reason);

/// <summary>What an administrator sends to remove something. The reason is required for a delete.</summary>
public sealed record AdminDeleteRequest(string? Reason);

/// <summary>A role change from the console: what the account should be, and why.</summary>
public sealed record AdminRoleRequest(string? Role, string? Reason);

/// <summary>
/// A partial edit: every field is optional and a field that is absent is left exactly as it is, so a
/// form that shows the current values can send only what the administrator actually changed.
/// </summary>
public sealed record AdminListingEditRequest(
    string? Title, string? AuthorText, decimal? PriceEgp, string? Condition, int? GenreId, string? Description);

public static class ModerationEndpoints
{
    private static readonly string[] ReportReasons =
        { "PIRATED_COPY", "FAKE_PRICE", "ALREADY_SOLD", "SPAM", "INAPPROPRIATE" };

    public static IEndpointRouteBuilder MapModerationEndpoints(this IEndpointRouteBuilder app)
    {
        var moderation = app.MapGroup("/api/moderation").WithTags("Moderation").RequireAuthorization();

        moderation.MapPost("/reports", async (ReportListingRequest request, HttpContext http,
            IModerationRepository repo, IListingRepository listings, INotices notices, CancellationToken ct) =>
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

            // The reporter hears that the report arrived, once. The seller is never told who reported
            // them, and never told at all until a moderator acts.
            try { await notices.ReportReceiptAsync(userId, listing, report!.Id, ct); }
            catch { /* a notice never fails the report it describes */ }

            return Results.Created($"/api/moderation/reports/{report!.Id}", new { report });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("ReportListing");

        var admin = moderation.MapGroup("/admin").RequireAuthorization("Admin");

        // Plans are granted by hand until there is a payment provider: the admin decides who is on
        // one and for how long, and the account's own page says what it is on and until when. A plan
        // is what an account may publish, so it is granted to an account - a person and a shop are
        // asked the same question, and the console finds either one by searching its name.
        admin.MapGet("/plans", async (IBookstoreRepository stores, CancellationToken ct) =>
            Results.Ok(new { items = await stores.ListPlanCatalogueAsync(ct) })).WithName("AdminListPlans");

        admin.MapGet("/users/{userId:guid}/plan", async (Guid userId, IBookstoreRepository stores,
            CancellationToken ct) =>
            Results.Ok(await stores.GetPlanStateAsync(userId, ct))).WithName("GetUserPlan");

        admin.MapPost("/users/{userId:guid}/plan", async (Guid userId, GrantPlanRequest request, HttpContext http,
            IBookstoreRepository stores, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request.PlanCode))
                return Results.ValidationProblem(Problem("planCode", "Choose a plan."));
            if (string.IsNullOrWhiteSpace(request.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why this account is getting a plan."));
            var days = request.Days is > 0 and <= 3650 ? request.Days!.Value : 30;

            var granted = await stores.GrantPlanAsync(userId, request.PlanCode.Trim(), days, adminId,
                request.Reason.Trim(), ct);
            return granted is null
                ? Results.ValidationProblem(Problem("planCode", "Unknown plan."))
                : Results.Ok(new { plan = granted });
        }).WithName("GrantUserPlan");

        admin.MapPost("/users/{userId:guid}/plan/revoke", async (Guid userId, AdminReasonRequest request,
            HttpContext http, IBookstoreRepository stores, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why the plan is ending."));

            var revoked = await stores.RevokePlanAsync(userId, adminId, request.Reason.Trim(), ct);
            return revoked ? Results.NoContent() : Results.NotFound();
        }).WithName("RevokeUserPlan");

        admin.MapGet("/reports", async (string? status, IModerationRepository repo, CancellationToken ct) =>
        {
            var filter = string.IsNullOrWhiteSpace(status) ? "OPEN" : status.ToUpperInvariant();
            if (filter is not ("OPEN" or "REVIEWED_VALID" or "DISMISSED" or "ALL"))
                return Results.ValidationProblem(Problem("status", "Unknown report status."));

            var items = await repo.ListReportsAsync(filter == "ALL" ? null : filter, 200, ct);
            return Results.Ok(new { items });
        }).WithName("ListReports");

        admin.MapPost("/reports/{id:guid}/review", async (Guid id, ReviewReportRequest request, HttpContext http,
            IModerationRepository repo, IReservationRepository reservations, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = string.IsNullOrWhiteSpace(request.Reason) ? "Reviewed by moderator." : request.Reason.Trim();

            var reviewed = await repo.ReviewReportAsync(id, adminId, request.Valid, reason, ct);
            if (!reviewed) return Results.Problem("This report is not open or does not exist.", statusCode: 409);

            // Upholding a report hides the listing, and a hidden listing cannot be held.
            if (request.Valid && await repo.ReportListingIdAsync(id, ct) is { } hiddenListing)
            {
                try { await reservations.CloseForModerationAsync(hiddenListing, ct); }
                catch { /* the review stands even when the notice cannot be written */ }
            }

            return Results.Ok(new { reportId = id, status = request.Valid ? "REVIEWED_VALID" : "DISMISSED" });
        }).WithName("ReviewReport");

        admin.MapPost("/listings/{id:guid}/hide", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, IListingRepository listings, IReservationRepository reservations,
            INotices notices, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = Reason(request.Reason);

            var hidden = await repo.SetListingStatusAsync(id, adminId, null, "HIDE_LISTING", reason, true, ct);
            if (!hidden) return Results.NotFound();

            // A hidden listing cannot be held: the buyer is told their hold has ended, rather than
            // finding a page that says "reserved" about a book nobody can reach.
            try { await reservations.CloseForModerationAsync(id, ct); }
            catch { /* the hide stands even when the notice cannot be written */ }

            // Taking a listing down is the one removal the seller did not do themselves, so it is
            // the one worth telling them about.
            var removed = await listings.GetByIdAsync(id, ct);
            if (removed is not null)
            {
                try { await notices.RemovedAsync(removed, ct); }
                catch { /* a notice never fails the action it describes */ }
            }
            return Results.NoContent();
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
            return UserOutcome(suspended);
        }).WithName("SuspendUser");

        admin.MapPost("/users/{id:guid}/ban", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var banned = await repo.SetUserStatusAsync(id, adminId, "BAN_USER", "BANNED", Reason(request.Reason), ct);
            return UserOutcome(banned);
        }).WithName("BanUser");

        // ---- the three destructive powers, and the two read models the console needs ----------

        admin.MapDelete("/listings/{id:guid}", async (Guid id, [FromBody] AdminDeleteRequest? request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request?.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why this listing is being deleted."));

            var deleted = await repo.DeleteListingAsync(id, adminId, request!.Reason!.Trim(), ct);
            return deleted
                ? Results.Ok(new { listingId = id, deleted = true })
                : Results.Problem("That listing does not exist or has already been deleted.", statusCode: 404);
        }).WithName("AdminDeleteListing");

        admin.MapDelete("/users/{id:guid}", async (Guid id, [FromBody] AdminDeleteRequest? request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request?.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why this account is being deleted."));
            if (id == adminId)
                return Results.Problem("You cannot delete your own account.", statusCode: 409);

            var deleted = await repo.DeleteUserAsync(id, adminId, request!.Reason!.Trim(), ct);
            return deleted == UserWriteOutcome.Done
                ? Results.Ok(new { userId = id, deleted = true })
                : UserOutcome(deleted);
        }).WithName("AdminDeleteUser");

        // Granting or revoking the administrator role, from the console. Until this existed the only
        // way was a manual database change with no record of who made it; now every change is a row
        // in moderation.actions with the administrator, the target and the reason.
        admin.MapPost("/users/{id:guid}/role", async (Guid id, AdminRoleRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request.Role))
                return Results.ValidationProblem(Problem("role", "Say which role this account should have."));
            if (string.IsNullOrWhiteSpace(request.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why the role is changing."));

            var role = request.Role!.Trim().ToUpperInvariant();
            if (role is not ("ADMIN" or "INDIVIDUAL" or "BOOKSTORE"))
                return Results.ValidationProblem(Problem("role", "That is not a role the site has."));

            var outcome = await repo.SetUserRoleAsync(id, adminId, role, request.Reason!.Trim(), ct);
            return outcome == UserWriteOutcome.Done
                ? Results.Ok(new { userId = id, role, changed = true })
                : UserOutcome(outcome);
        }).WithName("SetUserRole");

        admin.MapPatch("/listings/{id:guid}", async (Guid id, AdminListingEditRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();

            // The title is optional on a listing now, so an empty one sent here is a real answer -
            // the admin is clearing it - rather than "leave it alone". Null still means no change.
            var title = request.Title?.Trim();
            if (title is { Length: > 200 })
                return Results.ValidationProblem(Problem("title", "Keep the title under 200 characters."));
            if (title is { Length: > 0 and < 2 })
                return Results.ValidationProblem(Problem("title", "A title needs at least two characters."));

            var author = string.IsNullOrWhiteSpace(request.AuthorText) ? null : request.AuthorText!.Trim();
            if (author is { Length: > 200 })
                return Results.ValidationProblem(Problem("authorText", "Keep the author under 200 characters."));

            var condition = request.Condition?.Trim().ToUpperInvariant();
            if (condition is not null && condition is not ("NEW" or "LIKE_NEW" or "GOOD" or "ACCEPTABLE"))
                return Results.ValidationProblem(Problem("condition",
                    "Condition must be NEW, LIKE_NEW, GOOD or ACCEPTABLE."));

            if (request.PriceEgp is <= 0 or > 1_000_000)
                return Results.ValidationProblem(Problem("priceEgp", "Enter a price between 1 and 1,000,000 EGP."));

            var description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description!.Trim();
            if (description is { Length: > 4000 })
                return Results.ValidationProblem(Problem("description", "Keep the description under 4000 characters."));

            var edit = new AdminListingEdit(title, author, request.PriceEgp, condition, request.GenreId, description);
            var changed = string.Join(", ", new (string? Value, string Name)[]
            {
                (title, "title"), (author, "author"), (request.PriceEgp?.ToString(), "price"),
                (condition, "condition"), (request.GenreId?.ToString(), "category"), (description, "description")
            }.Where(pair => pair.Value is not null).Select(pair => pair.Name));

            if (changed.Length == 0)
                return Results.ValidationProblem(Problem("title", "Nothing to change."));

            var edited = await repo.EditListingAsync(id, adminId, edit, $"Edited {changed}.", ct);
            return edited
                ? Results.Ok(new { listingId = id, edited = changed })
                : Results.Problem("That listing does not exist or has been deleted.", statusCode: 404);
        }).WithName("AdminEditListing");

        // The console pages through this list a window at a time: `limit` is the window, `offset`
        // how far in it starts. Both are clamped, so a hand-written query cannot ask for everything
        // at once or walk backwards past the start.
        admin.MapGet("/users", async (string? q, int? limit, int? offset, IModerationRepository repo,
            CancellationToken ct) =>
        {
            var take = Math.Clamp(limit ?? 25, 1, 100);
            var skip = Math.Clamp(offset ?? 0, 0, 100_000);
            var users = await repo.SearchUsersAsync(q, take, skip, ct);
            return Results.Ok(new { items = users, query = q ?? string.Empty, offset = skip, limit = take });
        }).WithName("AdminSearchUsers");

        admin.MapGet("/users/{id:guid}", async (Guid id, IModerationRepository repo, CancellationToken ct) =>
        {
            var detail = await repo.GetUserAsync(id, ct);
            return detail is null ? Results.NotFound() : Results.Ok(detail);
        }).WithName("AdminGetUser");

        admin.MapGet("/stats", async (IModerationRepository repo, CancellationToken ct) =>
            Results.Ok(await repo.GetStatsAsync(ct))).WithName("AdminStats");

        return app;

    }

    private static string Reason(string? reason) =>
        string.IsNullOrWhiteSpace(reason) ? "Moderation action." : reason.Trim();

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    /// <summary>
    /// One place where a refused write becomes a sentence the console shows. The two refusals that
    /// matter - your own account, and the last administrator - are 409s, because the request is
    /// well formed and the state is what says no.
    /// </summary>
    private static IResult UserOutcome(UserWriteOutcome outcome) => outcome switch
    {
        UserWriteOutcome.Done => Results.NoContent(),
        UserWriteOutcome.NotFound => Results.Problem("That account does not exist or has already been deleted.",
            statusCode: StatusCodes.Status404NotFound),
        UserWriteOutcome.NotActive => Results.Problem(
            "That account is deleted or banned. Its role is not a thing to change.",
            statusCode: StatusCodes.Status409Conflict),
        UserWriteOutcome.Self => Results.Problem(
            "You cannot do this to your own account. Another administrator has to.",
            statusCode: StatusCodes.Status409Conflict),
        UserWriteOutcome.Busy => Results.Problem(
            "Another console action crossed this one, so nothing was written. Try again.",
            statusCode: StatusCodes.Status409Conflict),
        UserWriteOutcome.LastAdmin => Results.Problem(
            "This is the last administrator. Removing them would close the console for good.",
            statusCode: StatusCodes.Status409Conflict),
        _ => Results.Problem("That did not go through.", statusCode: StatusCodes.Status500InternalServerError),
    };
}

/// <summary>A plan to put a store on, and how long for. Days defaults to thirty when omitted.</summary>
public sealed record GrantPlanRequest(string? PlanCode, int? Days, string? Reason);
