namespace Azbakeya.Application.Abstractions;

public sealed record AdPlan(short Id, string Code, string Name, decimal PriceEgp, int? ListingCap, string Features);

public sealed record AdCampaign(
    Guid Id, Guid BookstoreUserId, string AdType, Guid? ListingId, string? BannerImageUrl,
    short? TargetGovernorateId, short? TargetDistrictId, short? TargetGenreId, string PricingModel,
    string BillingStatus, decimal BudgetEgp, decimal SpentEgp, DateTimeOffset StartsAt, DateTimeOffset EndsAt,
    string Status, DateTimeOffset CreatedAt);

public sealed record NewCampaign(
    Guid BookstoreUserId, string AdType, Guid? ListingId, string? BannerImageUrl,
    short? TargetGovernorateId, short? TargetDistrictId, short? TargetGenreId, string PricingModel,
    decimal BudgetEgp, DateTimeOffset StartsAt, DateTimeOffset EndsAt);

/// <summary>A shop asking for a plan, as it typed it. Nothing is charged and nothing is granted.</summary>
public sealed record NewPlanRequest(string ShopName, string Contact, string? PlanCode, string? Note, Guid? UserId);

/// <summary>One request in the console's list. IsRepeat is true when this shop had asked before.</summary>
public sealed record PlanRequestRow(
    Guid Id, string ShopName, string Contact, string? PlanCode, string? Note, string Status,
    DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, bool IsRepeat);

public interface IMonetizationRepository
{
    Task<IReadOnlyList<AdPlan>> GetActivePlansAsync(CancellationToken ct);
    Task<AdPlan?> GetPlanAsync(string code, CancellationToken ct);
    Task<IReadOnlyList<AdCampaign>> ListCampaignsAsync(Guid userId, CancellationToken ct);
    Task<AdCampaign?> GetCampaignAsync(Guid id, CancellationToken ct);
    Task<AdCampaign> CreateCampaignAsync(NewCampaign campaign, CancellationToken ct);
    Task<bool> UpdateCampaignAsync(Guid id, Guid userId, string? adType, Guid? listingId, string? bannerImageUrl,
        short? governorateId, short? districtId, short? genreId, string? pricingModel, decimal? budgetEgp,
        DateTimeOffset? startsAt, DateTimeOffset? endsAt, CancellationToken ct);
    Task<bool> SetCampaignStatusAsync(Guid id, Guid userId, string from, string to, CancellationToken ct);
    Task<bool> RecordEventAsync(Guid campaignId, short eventType, CancellationToken ct);
    Task<AdCampaign?> GetActiveCampaignForPlacementAsync(short? governorateId, short? genreId, CancellationToken ct);

    /// <summary>
    /// Records a shop's request for a plan. A second ask from the same contact updates the open one
    /// rather than leaving two rows to work through, and comes back marked as a repeat.
    /// </summary>
    Task<PlanRequestRow> SavePlanRequestAsync(NewPlanRequest request, CancellationToken ct);

    /// <summary>The console's list: requests still open, or all of them.</summary>
    Task<IReadOnlyList<PlanRequestRow>> ListPlanRequestsAsync(string? status, int limit, CancellationToken ct);

    /// <summary>Marks a request handled or declined. The row stays: the record is the point.</summary>
    Task<bool> ClosePlanRequestAsync(Guid id, string status, CancellationToken ct);
}
