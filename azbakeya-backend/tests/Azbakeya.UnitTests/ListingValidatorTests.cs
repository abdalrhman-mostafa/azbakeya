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
}
