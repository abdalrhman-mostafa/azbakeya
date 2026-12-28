using Azbakeya.Domain.Catalog;
using Azbakeya.Domain.Users;
using Azbakeya.Modules.Catalog;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// Which listings a moderator hears about. The rule has to be narrow: a reason that fires on a
/// listing that is perfectly fine is an alert an administrator learns to ignore.
/// </summary>
public class NeedsLookTests
{
    private static Listing Listing(string? title, string? coverUrl = "https://cdn.example/cover.jpg") => new()
    {
        Id = Guid.Parse("22222222-2222-2222-2222-222222222222"),
        SellerId = Guid.Parse("33333333-3333-3333-3333-333333333333"),
        Title = title!,
        Language = "ar",
        GenreId = 1,
        GovernorateId = 1,
        DistrictId = 1,
        ListingType = ListingType.SALE,
        Condition = ListingCondition.GOOD,
        CoverUrl = coverUrl,
        Quantity = 1,
        SellerType = SellerType.INDIVIDUAL,
        SourceMethod = SourceMethod.PHOTO_MANUAL,
        Status = ListingStatus.ACTIVE,
        CreatedAt = DateTimeOffset.UnixEpoch,
        UpdatedAt = DateTimeOffset.UnixEpoch
    };

    [Fact]
    public void A_listing_with_a_title_and_a_cover_raises_nothing()
    {
        Assert.Empty(NeedsLook.Reasons(Listing("زمن الخيول البيضاء"), photoCount: 0));
    }

    [Fact]
    public void A_listing_with_no_title_says_so()
    {
        Assert.Equal(new[] { NeedsLook.NoTitle }, NeedsLook.Reasons(Listing("   "), photoCount: 3));
    }

    [Fact]
    public void A_listing_with_no_picture_at_all_says_so()
    {
        Assert.Equal(new[] { NeedsLook.NoPhoto }, NeedsLook.Reasons(Listing("A Book", coverUrl: null), photoCount: 0));
    }

    [Fact]
    public void Photos_without_a_cover_are_still_a_picture()
    {
        // The cards fall back to the first photo, so this listing is not missing anything.
        Assert.Empty(NeedsLook.Reasons(Listing("A Book", coverUrl: null), photoCount: 2));
    }

    [Fact]
    public void A_listing_that_is_bare_on_both_counts_names_both_reasons()
    {
        var reasons = NeedsLook.Reasons(Listing("", coverUrl: null), photoCount: 0);
        Assert.Equal(new[] { NeedsLook.NoTitle, NeedsLook.NoPhoto }, reasons);
    }
}
