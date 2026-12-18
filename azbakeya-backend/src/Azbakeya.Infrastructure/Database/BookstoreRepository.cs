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

    private readonly IDbConnectionFactory _factory;

    public BookstoreRepository(IDbConnectionFactory factory) => _factory = factory;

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
             where seller_id = @userId and status in ('ACTIVE','RESERVED','DRAFT')
            """, new { userId });
    }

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
                  limit 1))
            """, new { userId });
    }
}
