namespace Azbakeya.Domain.Catalog;

public sealed record Listing
{
    public required Guid Id { get; init; }
    public required Guid SellerId { get; init; }
    public required SellerType SellerType { get; init; }

    /// <summary>
    /// How many people have this listing in their favourites, and how many times its page has been
    /// opened. Both are read from the rows that record them - catalog.favorites and
    /// catalog.listing_daily_views - and neither is a column on the listing: the counts are derived,
    /// so there is nothing to keep in step. Zero on a listing that has just been created.
    /// </summary>
    public int FavoriteCount { get; init; }

    public int ViewCount { get; init; }

    /// <summary>
    /// Whether the seller is a shop on a plan that puts its books first. Derived from the live
    /// subscription, never stored on the listing, so a plan that ends stops promoting at once.
    /// </summary>
    public bool Promoted { get; init; }

    /// <summary>
    /// The shop's own name and address, read from its profile, for the line under the book's title.
    /// Both are null for an individual seller, who is shown with nothing under the title, and null
    /// for a shop that has not named itself yet.
    /// </summary>
    public string? SellerName { get; init; }
    public string? SellerSlug { get; init; }

    /// <summary>The number this listing's buyers should use. Null falls back to the account's.</summary>
    public string? WhatsappNumber { get; init; }

    public string? FacebookUrl { get; init; }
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
    /// <summary>The edition as printed on the copy, when the seller gave one.</summary>
    public string? Edition { get; init; }
    /// <summary>Pages in the copy, when the seller gave them.</summary>
    public int? PageCount { get; init; }
    /// <summary>
    /// The year this edition was printed, when it is known. It is the edition's year, not the work's:
    /// a 2019 printing of a 1959 novel is a 2019 book. Nullable, because an old copy often has none
    /// and an unknown year is not zero and not this year.
    /// </summary>
    public short? PublicationYear { get; init; }
    /// <summary>The folio the listing detail prints as "No. 0142". Assigned by the database.</summary>
    public long CatalogNo { get; init; }
    /// <summary>The warm plate tone behind a cover, derived from the condition by the database.</summary>
    public string? CoverPlateTone { get; init; }
    public decimal? PriceEgp { get; init; }
    public required int Quantity { get; init; }
    public string? CoverUrl { get; init; }
    /// <summary>The shop branch this listing belongs to, when the seller named one.</summary>
    public Guid? BranchId { get; init; }
    public required SourceMethod SourceMethod { get; init; }
    public required ListingStatus Status { get; init; }
    public required DateTimeOffset CreatedAt { get; init; }
    public required DateTimeOffset UpdatedAt { get; init; }
    public DateTimeOffset? ExpiresAt { get; init; }
    public DateTimeOffset? SoldAt { get; init; }
}

public sealed record ListingPhoto(Guid Id, Guid ListingId, string ImageUrl, short SortOrder);

/// <summary>
/// One genre. <paramref name="ImportanceRank"/> is the editorial order the taxonomy is presented
/// in (1 first), stored on the row so the site reads the order from here rather than keeping one.
/// </summary>
public sealed record Genre(short Id, string Slug, string NameEn, string NameAr, short ImportanceRank);

public sealed record MasterBook(
    Guid Id, string? TitleEn, string? TitleAr, string TitleNormalized, short? GenreId, string? Description);

public sealed record BookEdition(
    Guid Id, Guid MasterBookId, string? Isbn13, string? Publisher, string Language,
    short? PublicationYear, string? CoverFormat, string? CoverImageUrl, string Source);
