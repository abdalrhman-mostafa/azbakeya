using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Modules.Ads;

public sealed record CreateCampaignRequest(
    string? AdType, Guid? ListingId, string? BannerImageUrl, short? TargetGovernorateId,
    short? TargetDistrictId, short? TargetGenreId, string? PricingModel, decimal BudgetEgp,
    DateTimeOffset StartsAt, DateTimeOffset EndsAt);

public sealed record UpdateCampaignRequest(
    string? AdType, Guid? ListingId, string? BannerImageUrl, short? TargetGovernorateId,
    short? TargetDistrictId, short? TargetGenreId, string? PricingModel, decimal? BudgetEgp,
    DateTimeOffset? StartsAt, DateTimeOffset? EndsAt);

public sealed record AdEventRequest(Guid CampaignId, string? EventType);

/// <summary>What a shop sends when it asks for a plan. Nothing here is a purchase.</summary>
public sealed record PlanRequestRequest(string? ShopName, string? Contact, string? PlanCode, string? Note);

/// <summary>The console closing a request it has dealt with.</summary>
public sealed record ClosePlanRequestRequest(string? Status);

public static class AdsEndpoints
{
    private static readonly string[] AdTypes = { "PROMOTED_LISTING", "STORE_BANNER" };
    private static readonly string[] PricingModels = { "FLAT_DAILY", "CPC", "CPM" };

    public static IEndpointRouteBuilder MapAdsEndpoints(this IEndpointRouteBuilder app)
    {
        var ads = app.MapGroup("/api").WithTags("Ads");

        ads.MapGet("/plans", async (IMonetizationRepository repo, CancellationToken ct) =>
            Results.Ok(new { items = await repo.GetActivePlansAsync(ct) })).WithName("ListPlans");

        // A shop asking for a plan. This is a request, not a checkout: no payment, no account needed,
        // and the answer it gets says so. The request is written down before it is emailed, because
        // an email gets lost and he still needs to see what came in - and because the console grants
        // a plan by hand, so the request is the thing the console works from.
        ads.MapPost("/plan-requests", async (PlanRequestRequest request, HttpContext http,
            IMonetizationRepository repo, IEmailSender email, IConfiguration config,
            ILoggerFactory logs, CancellationToken ct) =>
        {
            var shopName = request.ShopName?.Trim() ?? "";
            var contact = request.Contact?.Trim() ?? "";
            var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note!.Trim();

            if (shopName.Length is < 2 or > 120)
                return Results.ValidationProblem(Problem("shopName", "Say the shop's name."));
            if (contact.Length is < 5 or > 120)
                return Results.ValidationProblem(Problem("contact", "Leave a phone number or an email address."));
            if (note is { Length: > 500 })
                return Results.ValidationProblem(Problem("note", "Keep it under 500 characters."));

            var planCode = string.IsNullOrWhiteSpace(request.PlanCode) ? null : request.PlanCode!.Trim().ToUpperInvariant();
            if (planCode is not null && await repo.GetPlanAsync(planCode, ct) is null)
                return Results.ValidationProblem(Problem("planCode", "That is not a plan we have."));

            // A shop may ask before it has an account: the request is anonymous by design, and the
            // account it eventually uses is attached when there is one.
            Guid? userId = Guid.TryParse(
                http.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var id) ? id : null;

            var row = await repo.SavePlanRequestAsync(new NewPlanRequest(shopName, contact, planCode, note, userId), ct);

            // The email is a courtesy to whoever reads the inbox; the row is the record. A mail that
            // cannot be sent must not fail the request the shop just made.
            try
            {
                var to = config.GetValue<string>("PlanRequests:NotifyAddress") ?? "info@azbakeya.com";
                await email.SendAsync(new EmailMessage(
                    to,
                    $"Plan request: {row.ShopName}{(row.PlanCode is null ? "" : $" - {row.PlanCode}")}",
                    $"""
                     Shop: {row.ShopName}
                     Contact: {row.Contact}
                     Plan: {row.PlanCode ?? "not chosen"}
                     Note: {row.Note ?? "-"}
                     Asked: {row.UpdatedAt:yyyy-MM-dd HH:mm} UTC{(row.IsRepeat ? " (this shop has asked before)" : "")}

                     The console lists it under People. Nothing has been charged and no plan is on.
                     """,
                    null,
                    row.Contact.Contains('@') ? row.Contact : null),
                    ct);
            }
            catch (Exception cause)
            {
                logs.CreateLogger("Azbakeya.PlanRequests")
                    .LogWarning(cause, "A plan request was saved but its email did not go out.");
            }

            return Results.Created($"/api/plan-requests/{row.Id}", new { request = row, repeat = row.IsRepeat });
        }).RequireRateLimiting("auth").WithName("RequestPlan");

        // The console's list of requests, and the button that closes one. Both are admin only: this
        // is a queue of strangers' phone numbers.
        ads.MapGet("/moderation/admin/plan-requests", async (string? status, IMonetizationRepository repo,
            CancellationToken ct) =>
        {
            var filter = string.IsNullOrWhiteSpace(status) ? "OPEN" : status.ToUpperInvariant();
            if (filter is not ("OPEN" or "HANDLED" or "DECLINED" or "ALL"))
                return Results.ValidationProblem(Problem("status", "Unknown request status."));

            var items = await repo.ListPlanRequestsAsync(filter == "ALL" ? null : filter, 200, ct);
            return Results.Ok(new { items });
        }).RequireAuthorization("Admin").WithName("AdminListPlanRequests");

        ads.MapPost("/moderation/admin/plan-requests/{id:guid}/close", async (Guid id, ClosePlanRequestRequest request,
            IMonetizationRepository repo, CancellationToken ct) =>
        {
            var status = request.Status?.Trim().ToUpperInvariant();
            if (status is not ("HANDLED" or "DECLINED"))
                return Results.ValidationProblem(Problem("status", "A request closes as HANDLED or DECLINED."));

            var closed = await repo.ClosePlanRequestAsync(id, status, ct);
            return closed ? Results.NoContent() : Results.Problem("That request is not open.", statusCode: 409);
        }).RequireAuthorization("Admin").WithName("AdminClosePlanRequest");

        ads.MapGet("/ads/placement", async (short? governorateId, short? genreId, IMonetizationRepository repo,
            CancellationToken ct) =>
        {
            var campaign = await repo.GetActiveCampaignForPlacementAsync(governorateId, genreId, ct);
            return campaign is null ? Results.NoContent() : Results.Ok(new { campaign });
        }).WithName("GetAdPlacement");

        // Impressions and clicks are what a CPC or CPM campaign is billed on, so an anonymous caller
        // counting them is an anonymous caller writing someone's invoice. A signed-in viewer plus the
        // public rate limit is the least this can require.
        ads.MapPost("/ads/events", async (AdEventRequest request, IMonetizationRepository repo, CancellationToken ct) =>
        {
            short eventType;
            switch (request.EventType?.ToUpperInvariant())
            {
                case "IMPRESSION": eventType = 1; break;
                case "CLICK": eventType = 2; break;
                default:
                    return Results.ValidationProblem(Problem("eventType", "Event type must be IMPRESSION or CLICK."));
            }

            var campaign = await repo.GetCampaignAsync(request.CampaignId, ct);
            if (campaign is null) return Results.NotFound();
            if (campaign.Status != "ACTIVE" || campaign.BillingStatus != "PAID")
                return Results.Problem("Only a paid, active campaign records events.", statusCode: 409);

            await repo.RecordEventAsync(request.CampaignId, eventType, ct);
            return Results.Accepted();
        }).RequireAuthorization().RequireRateLimiting("public").WithName("RecordAdEvent");

        var campaigns = ads.MapGroup("/ads/campaigns").RequireAuthorization().WithTags("Ads");

        campaigns.MapGet("", async (HttpContext http, IMonetizationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            return Results.Ok(new { items = await repo.ListCampaignsAsync(userId, ct) });
        }).WithName("ListCampaigns");

        campaigns.MapPost("", async (CreateCampaignRequest request, HttpContext http,
            IMonetizationRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (http.User.FindFirstValue("account_type") != "BOOKSTORE")
                return Results.Problem("Only bookstore accounts can run campaigns.", statusCode: 403);

            var errors = Validate(request.AdType, request.BannerImageUrl, request.PricingModel, request.BudgetEgp,
                request.StartsAt, request.EndsAt, request.ListingId);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            if (request.ListingId is { } listingId)
            {
                var listing = await listings.GetByIdAsync(listingId, ct);
                if (listing is null || listing.SellerId != userId)
                    return Results.ValidationProblem(Problem("listingId", "Promote one of your own listings."));
            }

            var campaign = await repo.CreateCampaignAsync(new NewCampaign(userId, request.AdType!,
                request.ListingId, request.BannerImageUrl, request.TargetGovernorateId, request.TargetDistrictId,
                request.TargetGenreId, request.PricingModel!, request.BudgetEgp, request.StartsAt, request.EndsAt), ct);

            return Results.Created($"/api/ads/campaigns/{campaign.Id}", new { campaign });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("CreateCampaign");

        campaigns.MapPatch("/{id:guid}", async (Guid id, UpdateCampaignRequest request, HttpContext http,
            IMonetizationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var campaign = await repo.GetCampaignAsync(id, ct);
            if (campaign is null || campaign.BookstoreUserId != userId) return Results.NotFound();

            var updated = await repo.UpdateCampaignAsync(id, userId, request.AdType, request.ListingId,
                request.BannerImageUrl, request.TargetGovernorateId, request.TargetDistrictId,
                request.TargetGenreId, request.PricingModel, request.BudgetEgp, request.StartsAt, request.EndsAt, ct);
            return updated ? Results.NoContent() : Results.Problem("Only your own drafts can be edited.", statusCode: 409);
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("UpdateCampaign");

        campaigns.MapPost("/{id:guid}/activate", async (Guid id, HttpContext http, IMonetizationRepository repo,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var campaign = await repo.GetCampaignAsync(id, ct);
            if (campaign is null || campaign.BookstoreUserId != userId) return Results.NotFound();

            // No payment provider is wired up yet, so nothing can be paid and nothing may go live.
            if (campaign.BillingStatus != "PAID")
                return Results.Problem(
                    "This campaign has not been paid for. Payment capture is not implemented yet, so a campaign " +
                    "cannot be activated until a provider confirms the payment.",
                    statusCode: 409);

            var activated = await repo.SetCampaignStatusAsync(id, userId, "DRAFT", "ACTIVE", ct);
            return activated ? Results.NoContent() : Results.Problem("Only a draft campaign can be activated.", statusCode: 409);
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("ActivateCampaign");

        campaigns.MapPost("/{id:guid}/pause", async (Guid id, HttpContext http, IMonetizationRepository repo,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var campaign = await repo.GetCampaignAsync(id, ct);
            if (campaign is null || campaign.BookstoreUserId != userId) return Results.NotFound();

            var paused = await repo.SetCampaignStatusAsync(id, userId, "ACTIVE", "PAUSED", ct);
            return paused ? Results.NoContent() : Results.Problem("Only an active campaign can be paused.", statusCode: 409);
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("PauseCampaign");

        return app;
    }

    private static Dictionary<string, string[]> Validate(string? adType, string? bannerImageUrl, string? pricingModel,
        decimal budgetEgp, DateTimeOffset startsAt, DateTimeOffset endsAt, Guid? listingId)
    {
        var errors = new Dictionary<string, string[]>();
        void Fail(string field, string message) => errors[field] = new[] { message };

        if (adType is null || !AdTypes.Contains(adType)) Fail("adType", "Ad type must be PROMOTED_LISTING or STORE_BANNER.");
        if (adType == "PROMOTED_LISTING" && listingId is null) Fail("listingId", "A promoted listing needs a listing.");
        if (adType == "STORE_BANNER" && string.IsNullOrWhiteSpace(bannerImageUrl))
            Fail("bannerImageUrl", "A store banner needs an image.");
        if (pricingModel is null || !PricingModels.Contains(pricingModel))
            Fail("pricingModel", "Pricing model must be FLAT_DAILY, CPC or CPM.");
        if (budgetEgp <= 0) Fail("budgetEgp", "The budget must be greater than zero.");
        if (endsAt <= startsAt) Fail("endsAt", "The end date must be after the start date.");

        return errors;
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
