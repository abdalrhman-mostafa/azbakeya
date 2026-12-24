using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

/// <summary>The open request a second ask is folded into: its id and what it asked for.</summary>
public sealed record OpenPlanRequest(Guid Id, string? PlanCode, string? LatestPlanCode);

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

    /// <summary>
    /// One open request per shop, and a second ask is the same request.
    ///
    /// What a shop asks for first is kept: plan_code is written once and never again, latest_plan_code
    /// follows what it wants now, and every change of mind is a row in ads.plan_request_changes with
    /// the note that came with it. A shop that asked for 50 books and came back for 100 has not
    /// erased the first ask, and he can see the drift in the console.
    ///
    /// The whole thing runs in one transaction with the open row locked, so two asks arriving
    /// together cannot both decide there was no open request and insert two.
    /// </summary>
    public async Task<PlanRequestRow> SavePlanRequestAsync(NewPlanRequest request, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var open = await db.QuerySingleOrDefaultAsync<OpenPlanRequest?>("""
            select id as Id, plan_code as PlanCode, latest_plan_code as LatestPlanCode
              from ads.plan_requests
             where lower(contact) = lower(@Contact) and status = 'OPEN'
             for update
            """, new { request.Contact }, tx);

        Guid id;
        if (open is null)
        {
            id = await db.ExecuteScalarAsync<Guid>("""
                insert into ads.plan_requests (shop_name, contact, plan_code, latest_plan_code, note, user_id)
                values (@ShopName, @Contact, @PlanCode, @PlanCode, @Note, @UserId)
                returning id
                """, new
            {
                request.ShopName,
                request.Contact,
                request.PlanCode,
                request.Note,
                request.UserId
            }, tx);
        }
        else
        {
            id = open.Id;
            var current = open.LatestPlanCode ?? open.PlanCode;
            var changed = !string.Equals(current, request.PlanCode, StringComparison.OrdinalIgnoreCase);

            if (changed)
            {
                await db.ExecuteAsync("""
                    insert into ads.plan_request_changes (request_id, plan_code, note)
                    values (@id, @PlanCode, @Note)
                    """, new { id, request.PlanCode, request.Note }, tx);
            }

            await db.ExecuteAsync("""
                update ads.plan_requests
                   set shop_name = @ShopName,
                       latest_plan_code = @PlanCode,
                       note = coalesce(@Note, note),
                       user_id = coalesce(@UserId, user_id),
                       updated_at = now()
                 where id = @id
                """, new { id, request.ShopName, request.PlanCode, request.Note, request.UserId }, tx);
        }

        var row = await db.QuerySingleAsync<PlanRequestRow>("""
            select r.id as Id, r.shop_name as ShopName, r.contact as Contact,
                   coalesce(r.latest_plan_code, r.plan_code) as PlanCode,
                   r.note as Note, r.status as Status, r.created_at as CreatedAt, r.updated_at as UpdatedAt,
                   (exists (select 1 from ads.plan_requests p
                             where lower(p.contact) = lower(r.contact) and p.id <> r.id)
                    or exists (select 1 from ads.plan_request_changes c where c.request_id = r.id)) as IsRepeat
              from ads.plan_requests r
             where r.id = @id
            """, new { id }, tx);

        tx.Commit();
        return row;
    }

    public async Task<IReadOnlyList<PlanRequestRow>> ListPlanRequestsAsync(string? status, int limit,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<PlanRequestRow>("""
            select r.id as Id, r.shop_name as ShopName, r.contact as Contact, r.plan_code as PlanCode,
                   r.note as Note, r.status as Status, r.created_at as CreatedAt, r.updated_at as UpdatedAt,
                   exists (select 1 from ads.plan_requests p
                            where lower(p.contact) = lower(r.contact) and p.id <> r.id) as IsRepeat
              from ads.plan_requests r
             where (@status::text is null or r.status = @status)
             order by r.created_at desc
             limit @limit
            """, new { status, limit });
        return rows.ToList();
    }

    public async Task<bool> ClosePlanRequestAsync(Guid id, string status, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync("""
            update ads.plan_requests set status = @status, updated_at = now()
             where id = @id and status = 'OPEN'
            """, new { id, status }) > 0;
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
