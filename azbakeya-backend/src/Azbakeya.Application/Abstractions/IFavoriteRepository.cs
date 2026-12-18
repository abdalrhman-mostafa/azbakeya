using Azbakeya.Domain.Catalog;

namespace Azbakeya.Application.Abstractions;

public interface IFavoriteRepository
{
    Task<bool> AddAsync(Guid userId, Guid listingId, CancellationToken ct);
    Task<bool> RemoveAsync(Guid userId, Guid listingId, CancellationToken ct);
    Task<ListingPage> ListAsync(Guid userId, int page, int pageSize, CancellationToken ct);
    Task<bool> ExistsAsync(Guid userId, Guid listingId, CancellationToken ct);
    Task<bool> ListingExistsAsync(Guid listingId, CancellationToken ct);
}
