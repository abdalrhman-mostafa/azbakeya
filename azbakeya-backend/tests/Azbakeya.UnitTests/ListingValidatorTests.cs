using Azbakeya.Modules.Catalog;
using Xunit;

namespace Azbakeya.UnitTests;

public class ListingValidatorTests
{
    private static ListingValidator.Draft Valid() => new()
    {
        Title = "مقدمة في علم النفس",
        Language = "ar",
        GenreId = 2,
        GovernorateId = 1,
        DistrictId = 1,
        ListingType = "SALE",
        Condition = "GOOD",
        PriceEgp = 150m,
        Quantity = 1,
        SourceMethod = "PHOTO_MANUAL",
        Status = "ACTIVE"
    };

    [Fact]
    public void Valid_Sale_Has_No_Errors() => Assert.Empty(ListingValidator.Validate(Valid()));

    [Fact]
    public void A_listing_without_a_title_is_valid()
    {
        // He asked for this: a photo and a price are enough to publish. Nothing prints the empty
        // title either - every surface shows the fallback.
        var errors = ListingValidator.Validate(Valid() with { Title = null });
        Assert.DoesNotContain("title", errors.Keys);
        Assert.Empty(ListingValidator.Validate(Valid() with { Title = "   " }));
    }

    [Fact]
    public void A_one_character_title_is_still_refused()
    {
        var errors = ListingValidator.Validate(Valid() with { Title = "ك" });
        Assert.Contains("title", errors.Keys);
    }

    [Fact]
    public void Sale_Without_Price_Is_Rejected()
    {
        var errors = ListingValidator.Validate(Valid() with { PriceEgp = null });
        Assert.Contains("priceEgp", errors.Keys);
    }

    [Fact]
    public void Exchange_With_Price_Is_Rejected()
    {
        var errors = ListingValidator.Validate(Valid() with { ListingType = "EXCHANGE" });
        Assert.Contains("priceEgp", errors.Keys);
    }

    [Fact]
    public void Exchange_Without_Price_Is_Accepted()
    {
        var errors = ListingValidator.Validate(Valid() with { ListingType = "EXCHANGE", PriceEgp = null });
        Assert.Empty(errors);
    }

    [Fact]
    public void Active_With_Zero_Stock_Is_Rejected()
    {
        var errors = ListingValidator.Validate(Valid() with { Quantity = 0 });
        Assert.Contains("quantity", errors.Keys);
    }

    [Fact]
    public void Draft_With_Zero_Stock_Is_Accepted()
    {
        var errors = ListingValidator.Validate(Valid() with { Quantity = 0, Status = "DRAFT" });
        Assert.Empty(errors);
    }

    [Fact]
    public void Seller_Cannot_Set_Review_Status()
    {
        var errors = ListingValidator.Validate(Valid() with { Status = "HIDDEN_UNDER_REVIEW" });
        Assert.Contains("status", errors.Keys);
    }

    [Theory]
    [InlineData("9780131103627", true)]
    [InlineData("9780131103628", false)]
    [InlineData("978-0-13-110362-7", true)]
    [InlineData("12345", false)]
    [InlineData("abcdefghijklm", false)]
    public void Isbn13_Check_Digit(string isbn, bool expected) =>
        Assert.Equal(expected, ListingValidator.IsValidIsbn13(isbn));

    [Fact]
    public void Invalid_Isbn_Is_Reported_On_The_Listing()
    {
        var errors = ListingValidator.Validate(Valid() with { Isbn13 = "9780131103628" });
        Assert.Contains("isbn13", errors.Keys);
    }

    [Fact]
    public void Unknown_Language_Is_Rejected()
    {
        var errors = ListingValidator.Validate(Valid() with { Language = "es" });
        Assert.Contains("language", errors.Keys);
    }

    [Fact]
    public void Publisher_And_Https_Cover_Are_Accepted()
    {
        var errors = ListingValidator.Validate(Valid() with
        {
            Publisher = "HarperOne",
            CoverUrl = "https://covers.openlibrary.org/b/id/15091614-M.jpg",
            Isbn13 = "9780062315007"
        });
        Assert.Empty(errors);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("covers/local.jpg")]
    [InlineData("ftp://example.com/cover.jpg")]
    public void Cover_Must_Be_An_Http_Link(string cover)
    {
        var errors = ListingValidator.Validate(Valid() with { CoverUrl = cover });
        Assert.Contains("coverUrl", errors.Keys);
    }

    [Fact]
    public void Publisher_Longer_Than_200_Characters_Is_Rejected()
    {
        var errors = ListingValidator.Validate(Valid() with { Publisher = new string('x', 201) });
        Assert.Contains("publisher", errors.Keys);
    }

    [Theory]
    [InlineData("DRAFT", "ACTIVE", true)]
    [InlineData("ACTIVE", "SOLD", true)]
    [InlineData("ACTIVE", "EXCHANGED", true)]
    [InlineData("RESERVED", "ACTIVE", true)]
    [InlineData("SOLD", "ACTIVE", false)]
    [InlineData("EXCHANGED", "ACTIVE", false)]
    [InlineData("ACTIVE", "DRAFT", false)]
    [InlineData("ACTIVE", "HIDDEN_UNDER_REVIEW", false)]
    public void Transition_Rules(string from, string to, bool allowed)
    {
        var fromStatus = Enum.Parse<Azbakeya.Domain.Catalog.ListingStatus>(from);
        var toStatus = Enum.Parse<Azbakeya.Domain.Catalog.ListingStatus>(to);
        Assert.Equal(allowed, ListingValidator.IsAllowedTransition(fromStatus, toStatus));
    }

    // The bibliography is optional: a seller who does not know the edition or the page count must be
    // able to publish. The page count is the one field the ISBN lookup fills in by itself.
    [Fact]
    public void Edition_And_Page_Count_Are_Optional()
    {
        var errors = ListingValidator.Validate(Valid() with { Edition = null, PageCount = null });
        Assert.Empty(errors);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    [InlineData(20001)]
    public void Page_Count_Outside_The_Range_Is_Rejected(int pages)
    {
        var errors = ListingValidator.Validate(Valid() with { PageCount = pages });
        Assert.Contains("pageCount", errors.Keys);
    }

    [Fact]
    public void A_Photo_Uploaded_In_Development_May_Be_The_Cover()
    {
        var errors = ListingValidator.Validate(Valid() with
        {
            CoverUrl = "/api/dev/uploads/listings/6f1c1f9b2d3e4a5b8c7d6e5f4a3b2c1d/9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d.jpg"
        });
        Assert.Empty(errors);
    }

    [Theory]
    [InlineData("//evil.example/cover.jpg")]
    [InlineData("javascript:alert(1)")]
    [InlineData("ftp://example.com/cover.jpg")]
    public void A_Cover_That_Is_Not_An_Http_Image_Is_Rejected(string cover)
    {
        var errors = ListingValidator.Validate(Valid() with { CoverUrl = cover });
        Assert.Contains("coverUrl", errors.Keys);
    }

    // A draft still needs a price: catalog.listings.listings_price_required enforces it for every
    // non-EXCHANGE row, so a validator that let a draft through would turn into a 500 at the
    // database. The draft is relaxed in every other way (title, description, edition, pages).
    [Fact]
    public void Draft_Without_Price_Is_Rejected_Like_The_Database_Would()
    {
        var errors = ListingValidator.Validate(Valid() with { Status = "DRAFT", PriceEgp = null });
        Assert.Contains("priceEgp", errors.Keys);
    }

    // What a draft is relaxed about is the rest of the form: a title and a price are the two things
    // a listing cannot exist without (both are also NOT NULL / checked in catalog.listings).
    [Fact]
    public void Draft_Without_Description_Edition_Or_Pages_Is_Accepted()
    {
        var errors = ListingValidator.Validate(Valid() with
        {
            Status = "DRAFT", Description = null, Edition = null, PageCount = null
        });
        Assert.Empty(errors);
    }
}
