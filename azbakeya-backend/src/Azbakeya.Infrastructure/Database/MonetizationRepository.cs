using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class MonetizationRepository : IMonetizationRepository
{
    private const string CampaignColumns = """
        id AS Id, bookstore_user_id AS BookstoreUserId, ad_type AS AdType, listing_id AS ListingId,
        banner_image_url AS BannerImageUrl, target_governorate_id AS TargetGovernorateId,
        target_district_id AS TargetDistrictId, target_genre_id AS TargetGenreId,
        pricing_model AS PricingModel, billing_status AS BillingStatus, budget_egp AS BudgetEgp,
        spent_egp AS SpentEgp, starts_at AS StartsAt, ends_at AS EndsAt, status AS Status,
        created_at AS CreatedAt
        """;

    private readonly IDbConnectionFactory _factory;

    public MonetizationRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<IReadOnlyList<AdPlan>> GetActivePlansAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<AdPlan>("""
            select id as Id, code as Code, name as Name, price_egp as PriceEgp, listing_cap as ListingCap,
                   features::text as Features
              from ads.plans where is_active order by price_egp
            """);
        return rows.ToList();
    }

    public async Task<AdPlan?> GetPlanAsync(string code, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<AdPlan>("""
            select id as Id, code as Code, name as Name, price_egp as PriceEgp, listing_cap as ListingCap,
                   features::text as Features
              from ads.plans where code = @code and is_active
            """, new { code });
    }

    public async Task<IReadOnlyList<AdCampaign>> ListCampaignsAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<AdCampaign>(
            $"select {CampaignColumns} from ads.campaigns where bookstore_user_id = @userId order by created_at desc",
            new { userId });
        return rows.ToList();
    }

    public async Task<AdCampaign?> GetCampaignAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<AdCampaign>(
            $"select {CampaignColumns} from ads.campaigns where id = @id", new { id });
    }

    public async Task<AdCampaign> CreateCampaignAsync(NewCampaign campaign, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<AdCampaign>($"""
            insert into ads.campaigns
                (bookstore_user_id, ad_type, listing_id, banner_image_url, target_governorate_id,
                 target_district_id, target_genre_id, pricing_model, budget_egp, starts_at, ends_at)
            values (@BookstoreUserId, @AdType, @ListingId, @BannerImageUrl, @TargetGovernorateId,
                    @TargetDistrictId, @TargetGenreId, @PricingModel, @BudgetEgp, @StartsAt, @EndsAt)
            returning {CampaignColumns}
            """, campaign);
    }

    public async Task<bool> UpdateCampaignAsync(Guid id, Guid userId, string? adType, Guid? listingId,
        string? bannerImageUrl, short? governorateId, short? districtId, short? genreId, string? pricingModel,
        decimal? budgetEgp, DateTimeOffset? startsAt, DateTimeOffset? endsAt, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // Only drafts are editable; a running campaign's terms are fixed.
        var affected = await db.ExecuteAsync("""
            update ads.campaigns
               set ad_type = coalesce(@adType, ad_type),
                   listing_id = coalesce(@listingId, listing_id),
                   banner_image_url = coalesce(@bannerImageUrl, banner_image_url),
                   target_governorate_id = coalesce(@governorateId, target_governorate_id),
                   target_district_id = coalesce(@districtId, target_district_id),
                   target_genre_id = coalesce(@genreId, target_genre_id),
                   pricing_model = coalesce(@pricingModel, pricing_model),
                   budget_egp = coalesce(@budgetEgp, budget_egp),
                   starts_at = coalesce(@startsAt, starts_at),
                   ends_at = coalesce(@endsAt, ends_at)
             where id = @id and bookstore_user_id = @userId and status = 'DRAFT'
            """, new
        {
            id, userId, adType, listingId, bannerImageUrl, governorateId, districtId, genreId, pricingModel,
            budgetEgp, startsAt, endsAt
        });
        return affected > 0;
    }

    public async Task<bool> SetCampaignStatusAsync(Guid id, Guid userId, string from, string to, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("""
            update ads.campaigns set status = @to
             where id = @id and bookstore_user_id = @userId and status = @from
            """, new { id, userId, from, to }) > 0;
    }

    public async Task<bool> RecordEventAsync(Guid campaignId, short eventType, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("""
            insert into ads.ad_events (campaign_id, event_type) values (@campaignId, @eventType)
            """, new { campaignId, eventType }) > 0;
    }

    public async Task<AdCampaign?> GetActiveCampaignForPlacementAsync(short? governorateId, short? genreId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<AdCampaign>($"""
            select {CampaignColumns}
              from ads.campaigns
             where status = 'ACTIVE' and billing_status = 'PAID'
               and starts_at <= now() and ends_at > now()
               and spent_egp < budget_egp
               and (@governorateId::smallint is null or target_governorate_id is null
                    or target_governorate_id = @governorateId)
               and (@genreId::smallint is null or target_genre_id is null or target_genre_id = @genreId)
             order by created_at desc
             limit 1
            """, new { governorateId, genreId });
    }
}
