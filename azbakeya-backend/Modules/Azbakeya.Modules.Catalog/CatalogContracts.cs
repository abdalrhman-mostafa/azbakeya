using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// A new listing. There is deliberately no status here: a listing is always born a draft, and
/// going live is its own authorised transition (POST /listings/{id}/status) that re-checks what a
/// live listing needs. A client that sends a status has it ignored, not honoured.
/// </summary>
public sealed record CreateListingRequest(
    string? Title, string? AuthorText, string? Isbn13, string? Language, short GenreId,
    short GovernorateId, short DistrictId, string? ListingType, string? Condition, string? Description,
    decimal? PriceEgp, int Quantity, string? SourceMethod, Guid? BookEditionId,
    string? Publisher, string? CoverUrl, string? Edition, int? PageCount,
    string? WhatsappNumber = null, string? FacebookUrl = null,
    /// <summary>
    /// The year this edition was printed. Optional: a seller who does not know it sends nothing and
    /// the listing is created without one, which is the honest answer, not a guess.
    /// </summary>
    short? PublicationYear = null);

public sealed record UpdateListingRequest(
    string? Title, string? AuthorText, string? Isbn13, string? Language, short? GenreId,
    short? GovernorateId, short? DistrictId, string? ListingType, string? Condition, string? Description,
    decimal? PriceEgp, int? Quantity, string? Publisher, string? CoverUrl, string? Edition,
    int? PageCount, string? WhatsappNumber = null, string? FacebookUrl = null,
    /// <summary>Null leaves the year as it is; this patch cannot clear it.</summary>
    short? PublicationYear = null);

public sealed record ChangeStatusRequest(string? Status);

public sealed record PresignPhotoRequest(string? ContentType, long SizeBytes);

public sealed record PresignPhotoResponse(string UploadUrl, string ObjectKey, string PublicUrl, DateTimeOffset ExpiresAt);

public sealed record ConfirmPhotoRequest(string? ObjectKey, short? SortOrder);

public sealed record PhotoResponse(Guid Id, string ImageUrl, short SortOrder);

public sealed record ListingResponse(
    Guid Id, Guid SellerId, string SellerType, Guid? BookEditionId, string Title, string? AuthorText,
    string? Isbn13, string Language, short GenreId, short GovernorateId, short DistrictId,
    string ListingType, string Condition, string? Description, decimal? PriceEgp, int Quantity,
    string? CoverUrl, string SourceMethod, string Status, DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt, DateTimeOffset? ExpiresAt, DateTimeOffset? SoldAt,
    IReadOnlyList<PhotoResponse> Photos, string? Publisher, string? Edition, int? PageCount,
    short? PublicationYear,
    long CatalogNo, string? CoverPlateTone, Guid? BranchId, int FavoriteCount, int ViewCount,
    string? WhatsappNumber, string? FacebookUrl, bool Promoted = false, HoldResponse? Hold = null,
    /// <summary>
    /// The shop's name and address for the line under the book's title. Null for an individual, and
    /// for a shop that has not named itself, so the page knows to print nothing there.
    /// </summary>
    string? SellerName = null, string? SellerSlug = null);

/// <summary>
/// Why a book is off the shelf, as the page reads it. Three different things set RESERVED and they
/// end differently, so the page is told which one it is looking at.
///
/// The holder's name is only in the answer for the seller and for the holder themselves: a
/// signed-out visitor learns that the book is reserved, never by whom.
/// </summary>
public sealed record HoldResponse(string Kind, string? BuyerName, DateTimeOffset? ExpiresAt, bool Mine);

public static class HoldMapper
{
    public static HoldResponse? For(LiveHold? hold, Guid? viewerId, Guid sellerId)
    {
        if (hold is null) return null;

        var mine = hold.BuyerId is not null && viewerId == hold.BuyerId;
        var maySeeName = hold.Kind == HoldKind.RESERVATION && (mine || viewerId == sellerId);

        return new HoldResponse(hold.Kind.ToString(), maySeeName ? hold.BuyerName : null, hold.ExpiresAt, mine);
    }
}

/// <summary>
/// The seller's own numbers: totals for the whole store and a row per listing. Contacts are
/// clicks on a listing's WhatsApp or Facebook channel by a signed-in viewer.
/// </summary>
public sealed record SellerNumbersResponse(
    int Views, int Contacts, IReadOnlyList<ListingNumbersResponse> Listings);

public sealed record ListingNumbersResponse(Guid Id, string Title, int Views, int Contacts);

public sealed record PagedResponse<T>(IReadOnlyList<T> Items, int Page, int PageSize, int Total, int TotalPages)
{
    public static PagedResponse<T> From(IReadOnlyList<T> items, int page, int pageSize, int total) =>
        new(items, page, pageSize, total, pageSize <= 0 ? 0 : (int)Math.Ceiling(total / (double)pageSize));
}

public sealed record CreateBookRequest(
    string? TitleAr, string? TitleEn, short? GenreId, string? Description,
    string? Isbn13, string? Publisher, string? Language, short? PublicationYear, string? CoverFormat);

public sealed record BookResponse(
    Guid MasterBookId, string? TitleAr, string? TitleEn, short? GenreId, Guid? EditionId,
    string? Isbn13, string? Publisher, string? Language, short? PublicationYear);

public static class ListingMapper
{
    public static ListingResponse ToResponse(Listing listing, IReadOnlyList<ListingPhoto> photos,
        HoldResponse? hold = null) => new(
        listing.Id, listing.SellerId, listing.SellerType.ToString(), listing.BookEditionId, listing.Title,
        listing.AuthorText, listing.Isbn13, listing.Language, listing.GenreId, listing.GovernorateId,
        listing.DistrictId, listing.ListingType.ToString(), listing.Condition.ToString(), listing.Description,
        listing.PriceEgp, listing.Quantity, listing.CoverUrl, listing.SourceMethod.ToString(),
        listing.Status.ToString(), listing.CreatedAt, listing.UpdatedAt, listing.ExpiresAt, listing.SoldAt,
        photos.Select(p => new PhotoResponse(p.Id, p.ImageUrl, p.SortOrder)).ToList(), listing.Publisher,
        listing.Edition, listing.PageCount, listing.PublicationYear, listing.CatalogNo,
        listing.CoverPlateTone, listing.BranchId,
        listing.FavoriteCount, listing.ViewCount, listing.WhatsappNumber, listing.FacebookUrl,
        listing.Promoted, hold, listing.SellerName, listing.SellerSlug);
}
