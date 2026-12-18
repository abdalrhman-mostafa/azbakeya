using Azbakeya.Domain.Catalog;

namespace Azbakeya.Application.Abstractions;

public sealed record NewListing
{
    public required Guid SellerId { get; init; }
    public required SellerType SellerType { get; init; }
    public Guid? BookEditionId { get; init; }
    public required string Title { get; init; }
    public string? AuthorText { get; init; }
    public string? Isbn13 { get; init; }
    public required string Language { get; init; }
    public required short GenreId { get; init; }
    public required short GovernorateId { get; init; }
    public required short DistrictId { get; init; }
    public required ListingType ListingType { get; init; }
    public required ListingCondition Condition { get; init; }
    public string? Description { get; init; }
    public string? Publisher { get; init; }
    public string? Edition { get; init; }
    public int? PageCount { get; init; }
    public decimal? PriceEgp { get; init; }
    public required int Quantity { get; init; }
    public string? CoverUrl { get; init; }
    public required SourceMethod SourceMethod { get; init; }
    public required ListingStatus Status { get; init; }
}

public sealed record ListingPatch
{
    public string? Title { get; init; }
    public string? AuthorText { get; init; }
    public string? Isbn13 { get; init; }
    public string? Language { get; init; }
    public short? GenreId { get; init; }
    public short? GovernorateId { get; init; }
    public short? DistrictId { get; init; }
    public ListingType? ListingType { get; init; }
    public ListingCondition? Condition { get; init; }
    public string? Description { get; init; }
    public string? Publisher { get; init; }
    public string? Edition { get; init; }
    public int? PageCount { get; init; }
    public decimal? PriceEgp { get; init; }
    public int? Quantity { get; init; }
    public string? CoverUrl { get; init; }
}

public sealed record ListingQuery
{
    public string? Text { get; init; }
    public Guid? SellerId { get; init; }
    public short? GenreId { get; init; }
    public short? GovernorateId { get; init; }
    public short? DistrictId { get; init; }
    public string? Language { get; init; }
    public ListingCondition? Condition { get; init; }
    public ListingType? ListingType { get; init; }
    public SellerType? SellerType { get; init; }
    public decimal? MinPrice { get; init; }
    public decimal? MaxPrice { get; init; }
    public SortOrder Sort { get; init; } = SortOrder.NEWEST;
    public int Page { get; init; } = 1;
    public int PageSize { get; init; } = 20;
}

public sealed record ListingPage(IReadOnlyList<Listing> Items, int Total);

public interface IListingRepository
{
    Task<Listing?> GetByIdAsync(Guid id, CancellationToken ct);
    Task<ListingPage> SearchAsync(ListingQuery query, CancellationToken ct);
    Task<ListingPage> ListBySellerAsync(Guid sellerId, int page, int pageSize, CancellationToken ct);
    Task<Listing> CreateAsync(NewListing listing, CancellationToken ct);
    Task<bool> UpdateAsync(Guid id, Guid sellerId, ListingPatch patch, CancellationToken ct);
    Task<bool> UpdateStatusAsync(Guid id, Guid sellerId, ListingStatus status, DateTimeOffset? soldAt, CancellationToken ct);
    Task<IReadOnlyList<ListingPhoto>> GetPhotosAsync(Guid listingId, CancellationToken ct);
    Task<int> CountPhotosAsync(Guid listingId, CancellationToken ct);
    Task<ListingPhoto> AddPhotoAsync(Guid listingId, string imageUrl, short sortOrder, CancellationToken ct);
    Task<bool> DeletePhotoAsync(Guid listingId, Guid photoId, CancellationToken ct);
    Task SetCoverAsync(Guid listingId, string imageUrl, CancellationToken ct);
    Task<bool> IsCoverMissingAsync(Guid listingId, CancellationToken ct);
    Task IncrementDailyViewAsync(Guid listingId, CancellationToken ct);
    Task RecordContactClickAsync(Guid listingId, Guid sellerId, Guid viewerId, string channel, CancellationToken ct);
}
