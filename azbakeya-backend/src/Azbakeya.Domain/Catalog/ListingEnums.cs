namespace Azbakeya.Domain.Catalog;

public enum ListingType { SALE, EXCHANGE, BOTH }

public enum ListingStatus { DRAFT, ACTIVE, RESERVED, SOLD, EXCHANGED, HIDDEN_UNDER_REVIEW, EXPIRED }

public enum ListingCondition { NEW, LIKE_NEW, GOOD, ACCEPTABLE }

public enum SellerType { INDIVIDUAL, BOOKSTORE }

public enum SourceMethod { PHOTO_MANUAL, ISBN_SCAN, EXCEL_IMPORT }

/// <summary>
/// Every order Browse can ask for: four keys, each in both directions. The names are the ones the
/// API accepts on ?sort= (newest, oldest, price_asc, price_desc, pages_asc, pages_desc,
/// published_asc, published_desc); NEWEST is the default.
/// </summary>
public enum SortOrder
{
    NEWEST, OLDEST,
    PRICE_ASC, PRICE_DESC,
    PAGES_ASC, PAGES_DESC,
    PUBLISHED_ASC, PUBLISHED_DESC
}
