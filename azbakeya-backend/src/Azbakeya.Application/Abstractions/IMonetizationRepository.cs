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
}
