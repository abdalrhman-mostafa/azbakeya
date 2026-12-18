using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class FavoriteRepository : IFavoriteRepository
{
    private readonly IDbConnectionFactory _factory;
    private readonly IListingRepository _listings;

    public FavoriteRepository(IDbConnectionFactory factory, IListingRepository listings)
    {
        _factory = factory;
        _listings = listings;
    }

    public async Task<bool> AddAsync(Guid userId, Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var inserted = await db.ExecuteAsync("""
            insert into catalog.favorites (user_id, listing_id) values (@userId, @listingId)
            on conflict (user_id, listing_id) do nothing
            """, new { userId, listingId });
        return inserted > 0;
    }

    public async Task<bool> RemoveAsync(Guid userId, Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var deleted = await db.ExecuteAsync(
            "delete from catalog.favorites where user_id = @userId and listing_id = @listingId",
            new { userId, listingId });
        return deleted > 0;
    }

    public async Task<ListingPage> ListAsync(Guid userId, int page, int pageSize, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var total = await db.ExecuteScalarAsync<int>(
            "select count(*) from catalog.favorites where user_id = @userId", new { userId });

        var ids = (await db.QueryAsync<Guid>("""
            select listing_id from catalog.favorites
             where user_id = @userId
             order by created_at desc
             limit @take offset @skip
            """, new { userId, take = pageSize, skip = (page - 1) * pageSize })).ToList();

        if (ids.Count == 0) return new ListingPage(Array.Empty<Domain.Catalog.Listing>(), total);

        var items = new List<Domain.Catalog.Listing>(ids.Count);
        foreach (var id in ids)
        {
            var listing = await _listings.GetByIdAsync(id, ct);
            if (listing is not null) items.Add(listing);
        }

        return new ListingPage(items, total);
    }

    public async Task<bool> ExistsAsync(Guid userId, Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select exists(select 1 from catalog.favorites where user_id = @userId and listing_id = @listingId)",
            new { userId, listingId });
    }

    public async Task<bool> ListingExistsAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select exists(select 1 from catalog.listings where id = @listingId)", new { listingId });
    }
}
