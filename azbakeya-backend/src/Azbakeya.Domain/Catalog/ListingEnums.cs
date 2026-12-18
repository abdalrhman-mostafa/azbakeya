namespace Azbakeya.Domain.Catalog;

public enum ListingType { SALE, EXCHANGE, BOTH }

public enum ListingStatus { DRAFT, ACTIVE, RESERVED, SOLD, EXCHANGED, HIDDEN_UNDER_REVIEW, EXPIRED }

public enum ListingCondition { NEW, LIKE_NEW, GOOD, ACCEPTABLE }

public enum SellerType { INDIVIDUAL, BOOKSTORE }

public enum SourceMethod { PHOTO_MANUAL, ISBN_SCAN, EXCEL_IMPORT }

public enum SortOrder { NEWEST, PRICE_ASC, PRICE_DESC }
