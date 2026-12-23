using Microsoft.Extensions.Configuration;
using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class BookstoreRepository : IBookstoreRepository
{
    private const string ProfileColumns = """
        user_id AS UserId, store_name AS StoreName, bio AS Bio, listing_cap AS ListingCap,
        verified_at AS VerifiedAt, created_at AS CreatedAt
        """;

    private const string BranchColumns = """
        id AS Id, store_user_id AS StoreUserId, label AS Label, street_address AS StreetAddress,
        district_id AS DistrictId, lat AS Lat, lng AS Lng, phone AS Phone, working_hours::text AS WorkingHours
        """;

    /// <summary>The free ceiling: what an account has when it has bought nothing.</summary>
    private readonly int _freeCap;

    private readonly IDbConnectionFactory _factory;

    public BookstoreRepository(IDbConnectionFactory factory, IConfiguration config)
    {
        _factory = factory;
        // 25 published books for everyone who has bought nothing, unless configuration says
        // otherwise. A ceiling of 0 or less would be a bug, so it is read as no ceiling at all.
        var free = config.GetValue("ListingPlans:FreeCap", 25);
        _freeCap = free > 0 ? free : 0;
    }

    public async Task<BookstoreProfile?> GetProfileAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<BookstoreProfile>(
            $"select {ProfileColumns} from auth.bookstore_profiles where user_id = @userId", new { userId });
    }

    public async Task<BookstoreProfile> UpsertProfileAsync(Guid userId, string storeName, string? bio, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<BookstoreProfile>($"""
            insert into auth.bookstore_profiles (user_id, store_name, bio)
            values (@userId, @storeName, @bio)
            on conflict (user_id) do update set store_name = excluded.store_name, bio = excluded.bio
            returning {ProfileColumns}
            """, new { userId, storeName, bio });
    }

    public async Task<IReadOnlyList<BookstoreBranch>> GetBranchesAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<BookstoreBranch>(
            $"select {BranchColumns} from auth.bookstore_branches where store_user_id = @userId order by id",
            new { userId });
        return rows.ToList();
    }

    public async Task<BookstoreBranch> AddBranchAsync(Guid userId, string? label, string streetAddress, short? districtId,
        decimal? lat, decimal? lng, string? phone, string? workingHoursJson, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<BookstoreBranch>($"""
            insert into auth.bookstore_branches
                (store_user_id, label, street_address, district_id, lat, lng, phone, working_hours)
            values (@userId, @label, @streetAddress, @districtId, @lat, @lng, @phone, @workingHours::jsonb)
            returning {BranchColumns}
            """, new { userId, label, streetAddress, districtId, lat, lng, phone, workingHours = workingHoursJson });
    }

    public async Task<bool> UpdateBranchAsync(Guid userId, Guid branchId, string? label, string? streetAddress,
        short? districtId, string? phone, string? workingHoursJson, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update auth.bookstore_branches
               set label = coalesce(@label, label),
                   street_address = coalesce(@streetAddress, street_address),
                   district_id = coalesce(@districtId, district_id),
                   phone = coalesce(@phone, phone),
                   working_hours = coalesce(@workingHours::jsonb, working_hours)
             where id = @branchId and store_user_id = @userId
            """, new { branchId, userId, label, streetAddress, districtId, phone, workingHours = workingHoursJson });
        return affected > 0;
    }

    public async Task<bool> DeleteBranchAsync(Guid userId, Guid branchId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync(
            "delete from auth.bookstore_branches where id = @branchId and store_user_id = @userId",
            new { branchId, userId }) > 0;
    }

    public async Task<int> CountActiveListingsAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<int>("""
            select count(*) from catalog.listings
             where seller_id = @userId and status in ('ACTIVE','RESERVED')
            """, new { userId });
    }

    public async Task<StorePlan?> GetActivePlanAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<StorePlan>("""
            select p.id as PlanId, p.code as PlanCode, p.name as PlanName, p.price_egp as PriceEgp,
                   p.listing_cap as ListingCap, s.starts_at as StartsAt, s.ends_at as EndsAt
              from ads.subscriptions s
              join ads.plans p on p.id = s.plan_id
             where s.store_user_id = @userId and s.status = 'ACTIVE' and s.ends_at > now()
             order by s.ends_at desc
             limit 1
            """, new { userId });
    }

    public async Task<StorePlan?> GrantPlanAsync(Guid userId, string planCode, int days, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var planId = await db.ExecuteScalarAsync<short?>(
            "select id from ads.plans where code = @planCode and is_active", new { planCode });
        if (planId is null) return null;

        // One live plan per store: granting replaces whatever was running. A provider's checkout
        // would write exactly this row after a successful charge; nothing else has to change.
        await db.ExecuteAsync("""
            update ads.subscriptions set status = 'CANCELLED'
             where store_user_id = @userId and status = 'ACTIVE' and ends_at > now();
            insert into ads.subscriptions (store_user_id, plan_id, starts_at, ends_at, status)
            values (@userId, @planId, now(), now() + (@days || ' days')::interval, 'ACTIVE');
            """, new { userId, planId = planId.Value, days });
        return await GetActivePlanAsync(userId, ct);
    }

    public async Task<bool> RevokePlanAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update ads.subscriptions set status = 'CANCELLED', ends_at = now()
             where store_user_id = @userId and status = 'ACTIVE' and ends_at > now()
            """, new { userId });
        return affected > 0;
    }

    public async Task<IReadOnlyList<StorePlanRow>> ListStorePlansAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<StorePlanRow>("""
            select b.user_id as StoreUserId, b.store_name as StoreName,
                   p.code as PlanCode, p.name as PlanName,
                   (select max(s.ends_at) from ads.subscriptions s
                     where s.store_user_id = b.user_id and s.status = 'ACTIVE' and s.ends_at > now()) as EndsAt
              from auth.bookstore_profiles b
              left join lateral (
                  select s.plan_id from ads.subscriptions s
                   where s.store_user_id = b.user_id and s.status = 'ACTIVE' and s.ends_at > now()
                   order by s.ends_at desc limit 1) live on true
              left join ads.plans p on p.id = live.plan_id
             order by b.store_name
            """);
        return rows.ToList();
    }

    /// <summary>
    /// What this account may keep published: its own override, then its live plan, then the free
    /// ceiling. Null means no ceiling at all, which is what the top plan sells. Every account is
    /// asked the same question - the account type does not enter into it any more.
    /// </summary>
    public async Task<int?> GetListingCapAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<int?>("""
            select coalesce(
                (select listing_cap from auth.bookstore_profiles where user_id = @userId),
                (select p.listing_cap
                   from ads.subscriptions s
                   join ads.plans p on p.id = s.plan_id
                  where s.store_user_id = @userId and s.status = 'ACTIVE' and s.ends_at > now()
                  order by s.ends_at desc
                  limit 1),
                @freeCap)
            """, new { userId, freeCap = _freeCap });
    }
}
