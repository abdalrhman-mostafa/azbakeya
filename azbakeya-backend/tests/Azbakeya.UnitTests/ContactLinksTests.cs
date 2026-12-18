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
    [InlineData("www.fb.com/nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("@nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("nour.reads", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/nour.reads/", "https://www.facebook.com/nour.reads")]
    [InlineData("https://www.facebook.com/profile.php?id=100012345", "https://www.facebook.com/profile.php?id=100012345")]
    public void Facebook_Is_Normalised_To_One_Url(string input, string expected)
    {
        Assert.Equal(expected, ContactLinks.NormalizeFacebook(input));
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("https://instagram.com/nour.reads")]
    [InlineData("example.com/nour")]
    [InlineData("javascript:alert(1)")]
    public void Facebook_Value_For_Another_Site_Is_Null(string? input)
    {
        Assert.Null(ContactLinks.NormalizeFacebook(input));
    }

    [Fact]
    public void Normalising_Twice_Changes_Nothing()
    {
        var once = ContactLinks.NormalizeFacebook("https://facebook.com/nour.reads");
        Assert.Equal(once, ContactLinks.NormalizeFacebook(once));

        var number = ContactLinks.NormalizeWhatsApp("01001234567");
        Assert.Equal(number, ContactLinks.NormalizeWhatsApp(number));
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
}
