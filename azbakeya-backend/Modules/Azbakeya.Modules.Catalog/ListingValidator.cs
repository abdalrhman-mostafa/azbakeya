using Azbakeya.Domain.Catalog;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// Field and cross-field rules for listings. The database enforces the same invariants with check
/// constraints; this layer exists so the client gets a field-level message instead of a 500.
/// </summary>
public static class ListingValidator
{
    public static readonly string[] Languages = { "ar", "en", "fr", "de", "other" };
    public static readonly string[] CoverFormats = { "PAPERBACK", "HARDCOVER", "POCKET" };

    public sealed record Draft
    {
        public string? Title { get; init; }
        public string? AuthorText { get; init; }
        public string? Isbn13 { get; init; }
        public string? Language { get; init; }
        public short GenreId { get; init; }
        public short GovernorateId { get; init; }
        public short DistrictId { get; init; }
        public string? ListingType { get; init; }
        public string? Condition { get; init; }
        public string? Description { get; init; }
        public string? Publisher { get; init; }
        public string? Edition { get; init; }
        public int? PageCount { get; init; }
        /// <summary>The year this edition was printed, when the seller or the lookup gave one.</summary>
        public short? PublicationYear { get; init; }
        public string? CoverUrl { get; init; }
        public decimal? PriceEgp { get; init; }
        public int Quantity { get; init; }
        public string? SourceMethod { get; init; }
        public string? Status { get; init; }

        /// <summary>This listing's own contact channels; null means it has none of its own.</summary>
        public string? WhatsappNumber { get; init; }
        public string? FacebookUrl { get; init; }
    }

    public static Dictionary<string, string[]> Validate(Draft draft)
    {
        var errors = new Dictionary<string, string[]>();

        void Fail(string field, string message) => errors[field] = new[] { message };

        // The title is optional: a photo and a price are enough to publish, and a listing without
        // one is printed with a fallback rather than an empty line. A title that is given still has
        // to be a real one.
        if (!string.IsNullOrWhiteSpace(draft.Title) && draft.Title.Trim().Length < 2)
            Fail("title", "Enter the book title.");
        else if (draft.Title?.Trim().Length > 200)
            Fail("title", "Keep the title under 200 characters.");

        if (draft.Description is { Length: > 4000 })
            Fail("description", "Keep the description under 4000 characters.");

        if (draft.Publisher is { Length: > 200 })
            Fail("publisher", "Keep the publisher under 200 characters.");

        if (draft.Edition is { Length: > 120 })
            Fail("edition", "Keep the edition under 120 characters.");

        // A page count is either absent or a real count; the database enforces the same range.
        if (draft.PageCount is < 1 or > 20000)
            Fail("pageCount", "Pages must be between 1 and 20000, or left empty.");

        // A publication year is either absent or a plausible printing year. The database carries the
        // same range as a check constraint. A seller who does not know it leaves it empty: 0 and the
        // current year are guesses, and a guess in a bibliographic field is worse than a blank.
        if (draft.PublicationYear is < 1500 or > 2100)
            Fail("publicationYear", "Publication year must be between 1500 and 2100, or left empty.");

        // A cover is a link to an image (the ISBN lookup returns one), or a path on this site for a
        // photo the seller uploaded, which the API serves from /api/uploads.
        // Anything else is refused so the card never points at javascript: or a local file path.
        if (!string.IsNullOrWhiteSpace(draft.CoverUrl))
        {
            var cover = draft.CoverUrl.Trim();
            if (cover.Length > 1000) Fail("coverUrl", "Keep the cover link under 1000 characters.");
            else if (IsSitePath(cover)) { /* a same-site path: nothing to check beyond the shape */ }
            else if (!Uri.TryCreate(cover, UriKind.Absolute, out var coverUri)
                     || (coverUri.Scheme != Uri.UriSchemeHttp && coverUri.Scheme != Uri.UriSchemeHttps))
                Fail("coverUrl", "The cover must be an http or https image link.");
        }

        if (draft.Language is null || !Languages.Contains(draft.Language))
            Fail("language", "Language must be one of ar, en, fr, de, other.");

        if (draft.GenreId <= 0) Fail("genreId", "Choose a genre.");
        if (draft.GovernorateId <= 0) Fail("governorateId", "Choose a governorate.");
        if (draft.DistrictId <= 0) Fail("districtId", "Choose a district.");

        if (draft.ListingType is null || !Enum.TryParse<ListingType>(draft.ListingType, true, out var type))
            Fail("listingType", "Listing type must be SALE, EXCHANGE or BOTH.");

        if (draft.Condition is null || !Enum.TryParse<ListingCondition>(draft.Condition, true, out _))
            Fail("condition", "Condition must be NEW, LIKE_NEW, GOOD or ACCEPTABLE.");

        if (draft.SourceMethod is null || !Enum.TryParse<SourceMethod>(draft.SourceMethod, true, out _))
            Fail("sourceMethod", "Source method must be PHOTO_MANUAL, ISBN_SCAN or EXCEL_IMPORT.");

        var status = ListingStatus.DRAFT;
        if (draft.Status is not null && !Enum.TryParse(draft.Status, true, out status))
            Fail("status", "Unknown listing status.");
        else if (!ListingTransitions.IsSellerAssignable(status))
            Fail("status", "A seller cannot set that status.");

        // EXCHANGE listings carry no price; SALE and BOTH must have one. This holds for a draft
        // too: catalog.listings carries the same rule as a check constraint
        // (listings_price_required, 001_initial_schema.sql), so a draft without a price would fail
        // at the database and surface as a 500 rather than a field message.
        if (draft.ListingType is not null && Enum.TryParse<ListingType>(draft.ListingType, true, out type))
        {
            if (type == ListingType.EXCHANGE)
            {
                if (draft.PriceEgp is not null) Fail("priceEgp", "An EXCHANGE listing cannot have a price.");
            }
            else if (draft.PriceEgp is null)
            {
                Fail("priceEgp", "A price in EGP is required for SALE and BOTH listings.");
            }
        }

        // A price is what a buyer reads first, so 0 is not a price: it either means the seller has
        // not decided or it is a giveaway, and a giveaway is an EXCHANGE listing with no price at
        // all. The floor keeps a free-looking card out of Browse until that is a deliberate feature.
        if (draft.PriceEgp is < 1) Fail("priceEgp", "Price must be at least 1 EGP.");
        if (draft.PriceEgp is > 9_999_999.99m) Fail("priceEgp", "Price is too large.");

        if (draft.Quantity < 0) Fail("quantity", "Quantity cannot be negative.");
        if (status == ListingStatus.ACTIVE && draft.Quantity < 1)
            Fail("quantity", "An active listing needs at least one copy available.");

        if (!string.IsNullOrWhiteSpace(draft.Isbn13) && !IsValidIsbn13(draft.Isbn13.Trim()))
            Fail("isbn13", "ISBN-13 must be 13 digits with a valid check digit.");

        return errors;
    }

    /// <summary>
    /// A path on this site, such as "/api/dev/uploads/listings/....jpg". Protocol-relative values
    /// ("//elsewhere.example/x.jpg") are not site paths and fall through to the URL check.
    /// </summary>
    public static bool IsSitePath(string value) =>
        value.StartsWith('/') && !value.StartsWith("//", StringComparison.Ordinal);

    /// <summary>ISBN-13 check digit: alternating weights 1 and 3, total divisible by 10.</summary>
    public static bool IsValidIsbn13(string value)
    {
        var digits = value.Replace("-", string.Empty).Replace(" ", string.Empty);
        if (digits.Length != 13 || !digits.All(char.IsAsciiDigit)) return false;

        var sum = 0;
        for (var i = 0; i < 12; i++)
            sum += (digits[i] - '0') * (i % 2 == 0 ? 1 : 3);

        var check = (10 - sum % 10) % 10;
        return check == digits[12] - '0';
    }

    public static bool IsAllowedTransition(ListingStatus from, ListingStatus to) =>
        from != to && ListingTransitions.IsAllowed(from, to);
}
