using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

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

public static class AdsEndpoints
{
    private static readonly string[] AdTypes = { "PROMOTED_LISTING", "STORE_BANNER" };
    private static readonly string[] PricingModels = { "FLAT_DAILY", "CPC", "CPM" };

    public static IEndpointRouteBuilder MapAdsEndpoints(this IEndpointRouteBuilder app)
    {
        var ads = app.MapGroup("/api").WithTags("Ads");

        ads.MapGet("/plans", async (IMonetizationRepository repo, CancellationToken ct) =>
            Results.Ok(new { items = await repo.GetActivePlansAsync(ct) })).WithName("ListPlans");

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
