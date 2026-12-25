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
    /// <summary>The year this edition was printed, when the seller or the lookup gave one.</summary>
    public short? PublicationYear { get; init; }
    public decimal? PriceEgp { get; init; }
    public required int Quantity { get; init; }
    public string? CoverUrl { get; init; }
    /// <summary>The shop branch this listing belongs to, when the seller named one.</summary>
    public Guid? BranchId { get; init; }
    public required SourceMethod SourceMethod { get; init; }
    public required ListingStatus Status { get; init; }

    /// <summary>The channels buyers should use for this listing. Null falls back to the account's.</summary>
    public string? WhatsappNumber { get; init; }
    public string? FacebookUrl { get; init; }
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
    /// <summary>Null leaves the listing's own year alone; there is no way to clear it from here.</summary>
    public short? PublicationYear { get; init; }
    public decimal? PriceEgp { get; init; }
    public int? Quantity { get; init; }
    public string? CoverUrl { get; init; }

    /// <summary>The contact channels for this listing. Null leaves the listing's own value alone.</summary>
    public string? WhatsappNumber { get; init; }
    public string? FacebookUrl { get; init; }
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

/// <summary>
/// What one of a seller's listings has done: how many people opened it and how many of them
/// asked to reach the seller. Both come from the rows that record the events.
/// </summary>
public sealed record ListingNumbers(Guid ListingId, string Title, int Views, int Contacts);

public sealed record GenreCount(short GenreId, int Count);

public interface IListingRepository
{
    Task<Listing?> GetByIdAsync(Guid id, CancellationToken ct);
    Task<ListingPage> SearchAsync(ListingQuery query, CancellationToken ct);
    Task<ListingPage> ListBySellerAsync(Guid sellerId, int page, int pageSize, CancellationToken ct);

    /// <summary>
    /// Whether this seller has anything on sale right now. The public seller card publishes contact
    /// details only for a seller who does: an account with nothing listed is a buyer, and a buyer's
    /// WhatsApp number is not the site's to hand out.
    /// </summary>
    Task<bool> HasActiveListingAsync(Guid sellerId, CancellationToken ct);

    /// <summary>Active listings per genre. The browse index prints these numbers next to a genre.</summary>
    Task<IReadOnlyList<GenreCount>> GenreCountsAsync(CancellationToken ct);
    Task<Listing> CreateAsync(NewListing listing, CancellationToken ct);

    /// <summary>
    /// Inserts every listing in one transaction: either the whole sheet lands or none of it does.
    /// Returns the new ids in the order they were given.
    /// </summary>
    Task<IReadOnlyList<Guid>> CreateManyAsync(IReadOnlyList<NewListing> listings, CancellationToken ct);

    /// <summary>Records a completed sheet import. Written after the listings are committed.</summary>
    Task<Guid> RecordBulkImportAsync(Guid sellerId, string accountType, int rowCount, int imported, int failed, CancellationToken ct);
    Task<bool> UpdateAsync(Guid id, Guid sellerId, ListingPatch patch, CancellationToken ct);
    Task<bool> UpdateStatusAsync(Guid id, Guid sellerId, ListingStatus status, DateTimeOffset? soldAt, CancellationToken ct);
    Task<IReadOnlyList<ListingPhoto>> GetPhotosAsync(Guid listingId, CancellationToken ct);
    Task<int> CountPhotosAsync(Guid listingId, CancellationToken ct);
    Task<ListingPhoto> AddPhotoAsync(Guid listingId, string imageUrl, short sortOrder, CancellationToken ct);
    Task<bool> DeletePhotoAsync(Guid listingId, Guid photoId, CancellationToken ct);
    /// <summary>Points the listing at a cover, or at none when the last photo is deleted.</summary>
    Task SetCoverAsync(Guid listingId, string? imageUrl, CancellationToken ct);
    Task<bool> IsCoverMissingAsync(Guid listingId, CancellationToken ct);
    Task IncrementDailyViewAsync(Guid listingId, CancellationToken ct);

    /// <summary>
    /// Counts a view once per viewer per listing per day, and says whether it counted. The same
    /// person refreshing the page is not a second reader.
    /// </summary>
    Task<bool> TryRecordViewAsync(Guid listingId, string viewerKey, CancellationToken ct);
    Task RecordContactClickAsync(Guid listingId, Guid sellerId, Guid viewerId, string channel, CancellationToken ct);

    /// <summary>
    /// Views and contact clicks for every listing this seller has, including sold and draft ones.
    /// A deleted listing is left out, the same as everywhere else.
    /// </summary>
    Task<IReadOnlyList<ListingNumbers>> SellerNumbersAsync(Guid sellerId, CancellationToken ct);
}
