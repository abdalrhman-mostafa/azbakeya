using Azbakeya.Domain.Users;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The contact link builders. These are the rules the WhatsApp and Facebook buttons depend on, so
/// every shape a seller might type is pinned here.
/// </summary>
public class ContactLinksTests
{
    [Theory]
    [InlineData("+20 100 123 4567", "+201001234567")]
    [InlineData("+201001234567", "+201001234567")]
    [InlineData("00201001234567", "+201001234567")]
    [InlineData("01001234567", "+201001234567")]     // the Egyptian mobile typed locally
    [InlineData("1001234567", "+201001234567")]      // the same, with the trunk 0 dropped
    [InlineData("  0100 123 4567  ", "+201001234567")]
    [InlineData("+44 7700 900123", "+447700900123")] // another country, written in full
    public void WhatsApp_Number_Is_Normalised_To_E164(string input, string expected)
    {
        Assert.Equal(expected, ContactLinks.NormalizeWhatsApp(input));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    [InlineData("not a number")]
    [InlineData("12345")]            // too short to be dialable
    [InlineData("0123456789")]       // an Egyptian landline: ambiguous, so refused
    public void WhatsApp_Number_That_Cannot_Be_Dialled_Is_Null(string? input)
    {
        Assert.Null(ContactLinks.NormalizeWhatsApp(input));
    }

    [Theory]
    [InlineData("facebook.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://facebook.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("http://m.facebook.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://web.facebook.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://mbasic.facebook.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("www.fb.com/nour.reads", "https://www.facebook.com/nour.reads")]  // the shape that used to be refused
    [InlineData("fb.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.fb.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://m.fb.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("fb.me/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://fb.me/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://m.me/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("@nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("facebook.com/Nour.Reads", "https://www.facebook.com/Nour.Reads")]
    [InlineData("  https://www.facebook.com/nour.reads  ", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/nour.reads/", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/nour.reads?ref=bookmarks", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/nour.reads#about", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/profile.php?id=100012345", "https://www.facebook.com/profile.php?id=100012345")]
    [InlineData("https://facebook.com/profile.php?id=100012345&ref=tn", "https://www.facebook.com/profile.php?id=100012345")]
    [InlineData("profile.php?id=100012345", "https://www.facebook.com/profile.php?id=100012345")]
    public void Facebook_Is_Normalised_To_One_Url(string input, string expected)
    {
        Assert.Equal(expected, ContactLinks.NormalizeFacebook(input));
    }

    [Theory]
    [InlineData("facebook.com/أحمد", "https://www.facebook.com/%D8%A3%D8%AD%D9%85%D8%AF")]
    [InlineData("https://www.facebook.com/أحمد", "https://www.facebook.com/%D8%A3%D8%AD%D9%85%D8%AF")]
    [InlineData("https://www.facebook.com/%D8%A3%D8%AD%D9%85%D8%AF", "https://www.facebook.com/%D8%A3%D8%AD%D9%85%D8%AF")]
    [InlineData("m.facebook.com/أحمد/", "https://www.facebook.com/%D8%A3%D8%AD%D9%85%D8%AF")]
    [InlineData("facebook.com/أحمد.٢٠٢٤", "https://www.facebook.com/%D8%A3%D8%AD%D9%85%D8%AF.%D9%A2%D9%A0%D9%A2%D9%A4")]
    public void Facebook_Handle_In_Arabic_Is_Kept_As_One_Url(string input, string expected)
    {
        Assert.Equal(expected, ContactLinks.NormalizeFacebook(input));
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("https://instagram.com/nour.reads")]
    [InlineData("example.com/nour")]
    [InlineData("javascript:alert(1)")]
    [InlineData("https://www.facebook.com.evil.example/nour")]
    [InlineData("notfacebook.com/nour")]
    public void Facebook_Value_For_Another_Site_Is_Null(string? input)
    {
        Assert.Null(ContactLinks.NormalizeFacebook(input));
    }

    [Theory]
    [InlineData("https://www.facebook.com")]              // a bare domain is not a profile
    [InlineData("https://www.facebook.com/")]
    [InlineData("facebook.com")]
    [InlineData("fb.com")]
    [InlineData("fb.me")]
    [InlineData("https://m.me")]
    [InlineData("https://www.facebook.com/nour.reads/posts/123")]
    [InlineData("https://www.facebook.com/nour.reads/photos/a.123/456")]
    [InlineData("https://www.facebook.com/photo.php?fbid=123")]
    [InlineData("https://www.facebook.com/watch/?v=123")]
    [InlineData("https://www.facebook.com/reel/123")]
    [InlineData("https://www.facebook.com/groups/12345")]
    [InlineData("https://www.facebook.com/share/abc123")]
    [InlineData("https://www.facebook.com/story.php?story_fbid=1&id=2")]
    [InlineData("https://www.facebook.com/pages/Nour/12345")]
    [InlineData("https://www.facebook.com/profile.php")]  // the numeric form without its id
    [InlineData("https://www.facebook.com/profile.php?id=abc")]
    [InlineData("https://www.facebook.com/nour%2Freads")] // an encoded slash is not a handle
    public void Facebook_Value_That_Is_Not_A_Profile_Is_Null(string input)
    {
        Assert.Null(ContactLinks.NormalizeFacebook(input));
    }

    [Fact]
    public void Normalising_Twice_Changes_Nothing()
    {
        var once = ContactLinks.NormalizeFacebook("https://facebook.com/nour.reads");
        Assert.Equal(once, ContactLinks.NormalizeFacebook(once));

        var arabic = ContactLinks.NormalizeFacebook("facebook.com/أحمد");
        Assert.Equal(arabic, ContactLinks.NormalizeFacebook(arabic));

        var numeric = ContactLinks.NormalizeFacebook("https://www.facebook.com/profile.php?id=100012345&ref=x");
        Assert.Equal(numeric, ContactLinks.NormalizeFacebook(numeric));

        var number = ContactLinks.NormalizeWhatsApp("01001234567");
        Assert.Equal(number, ContactLinks.NormalizeWhatsApp(number));
    }

    [Theory]
    [InlineData("facebook.com/nour.reads")]
    [InlineData("www.fb.com/nour.reads")]
    [InlineData("fb.me/nour.reads")]
    [InlineData("@nour.reads")]
    [InlineData("nour.reads")]
    [InlineData("facebook.com/أحمد")]
    [InlineData("profile.php?id=100012345")]
    [InlineData("https://www.facebook.com/profile.php?id=100012345")]
    public void Every_Canonical_Value_Fits_The_Column_Constraint(string input)
    {
        // 006_seller_contact.sql rejects anything else, so this must hold for every value written.
        var canonical = ContactLinks.NormalizeFacebook(input);

        Assert.NotNull(canonical);
        Assert.Matches(@"^https://www\.facebook\.com/[A-Za-z0-9._%/?=&-]+$", canonical);
    }

    [Fact]
    public void WhatsApp_Link_Carries_The_Message_And_No_Plus()
    {
        var link = ContactLinks.WhatsAppLink("0100 123 4567", "Is it still available?");

        Assert.NotNull(link);
        Assert.StartsWith("https://wa.me/201001234567?text=", link);
        Assert.Contains("still%20available", link);
        Assert.Null(ContactLinks.WhatsAppLink(null, "hello"));
    }

    [Theory]
    [InlineData("nour", "https://www.instagram.com/nour")]
    [InlineData("@nour", "https://www.instagram.com/nour")]
    [InlineData("nour.reads", "https://www.instagram.com/nour.reads")]
    [InlineData("instagram.com/nour", "https://www.instagram.com/nour")]
    [InlineData("https://instagram.com/nour/", "https://www.instagram.com/nour")]
    [InlineData("https://www.instagram.com/nour?hl=en", "https://www.instagram.com/nour")]
    [InlineData("  @nour.reads  ", "https://www.instagram.com/nour.reads")]
    public void Instagram_Becomes_One_Canonical_Link(string input, string expected)
    {
        Assert.Equal(expected, ContactLinks.NormalizeInstagram(input));
    }

    [Theory]
    [InlineData("facebook.com/nour")]          // another site, not a handle
    [InlineData("example.com")]
    [InlineData("https://www.facebook.com/nour")]
    [InlineData("https://instagram.com/nour/p/abc")]  // a post, not a profile
    [InlineData("nour reads")]                 // a space is not in Instagram's rule
    [InlineData("nour!")]
    [InlineData(".nour")]
    [InlineData("nour.")]
    [InlineData("averyveryverylongusernamethatgoesonandonandon")]  // over thirty
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public void Instagram_Refuses_What_Is_Not_A_Profile(string? input)
    {
        Assert.Null(ContactLinks.NormalizeInstagram(input));
    }

    [Theory]
    [InlineData("nour")]
    [InlineData("@nour")]
    [InlineData("nour.reads_1")]
    [InlineData("instagram.com/nour")]
    [InlineData("https://www.instagram.com/nour")]
    public void Every_Instagram_Value_Fits_The_Column_Constraint(string input)
    {
        // 034_instagram_contact.sql rejects anything else, so this must hold for every value written.
        var canonical = ContactLinks.NormalizeInstagram(input);

        Assert.NotNull(canonical);
        Assert.Matches(@"^https://www\.instagram\.com/[A-Za-z0-9._]{1,30}$", canonical);
    }

    [Theory]
    [InlineData("yourshop.com", "https://yourshop.com")]
    [InlineData("www.yourshop.com", "https://www.yourshop.com")]
    [InlineData("https://yourshop.com/", "https://yourshop.com")]
    [InlineData("http://yourshop.com", "https://yourshop.com")]              // every browser tries https first
    [InlineData("  YourShop.com/Books?page=2  ", "https://yourshop.com/Books?page=2")]
    [InlineData("https://shop.example.co.uk/ar", "https://shop.example.co.uk/ar")]
    public void Website_Becomes_One_Canonical_Address(string input, string expected)
    {
        Assert.Equal(expected, ContactLinks.NormalizeWebsite(input));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("javascript:alert(1)")]        // no scheme separator, so read as a host and refused
    [InlineData("data:text/html,hello")]
    [InlineData("mailto:me@example.com")]
    [InlineData("localhost:3000")]             // a host with no dot is not a public address
    [InlineData("http://localhost")]
    [InlineData("https://user:pass@shop.com")]  // a credential in a public column
    [InlineData("https://shop.com:8443/")]      // the canonical form would drop the port
    [InlineData("two words.com")]
    [InlineData("yourshop")]                    // no top level at all
    public void Website_Refuses_What_Is_Not_An_Address(string? input)
    {
        Assert.Null(ContactLinks.NormalizeWebsite(input));
    }

    [Theory]
    [InlineData("nour")]
    [InlineData("@nour")]
    [InlineData("nour.reads_1")]
    [InlineData("tiktok.com/@nour")]
    [InlineData("https://www.tiktok.com/@nour")]
    [InlineData("https://www.tiktok.com/@nour/")]
    public void Every_TikTok_Value_Fits_The_Column_Constraint(string input)
    {
        // 038_profile_platform_links.sql rejects anything else, so this must hold for every value written.
        var canonical = ContactLinks.NormalizeTikTok(input);

        Assert.NotNull(canonical);
        Assert.Matches(@"^https://www\.tiktok\.com/@[A-Za-z0-9._]{1,24}$", canonical);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("tiktok.com/@nour/video/123")]  // a video is not a profile
    [InlineData("https://vm.tiktok.com/ZM123/")] // a share link is not a profile
    [InlineData("https://www.tiktok.com/t/ZT123/")]
    [InlineData("instagram.com/nour")]
    [InlineData("nour reads")]
    [InlineData("a-very-long-tiktok-name-over-24")]
    public void TikTok_Refuses_What_Is_Not_A_Profile(string? input)
    {
        Assert.Null(ContactLinks.NormalizeTikTok(input));
    }
}
