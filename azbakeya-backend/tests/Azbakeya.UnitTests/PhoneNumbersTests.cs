using Azbakeya.Domain.Users;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The E.164 rules every phone number goes through: the sign-up form, the seller contact links and
/// the API. A number that cannot exist in its own country is refused rather than padded, which is
/// what used to turn a London number into a broken Egyptian one.
/// </summary>
public class PhoneNumbersTests
{
    [Theory]
    [InlineData("+20 100 123 4567", "+201001234567")]
    [InlineData("+201001234567", "+201001234567")]
    [InlineData("00201001234567", "+201001234567")]
    [InlineData("01001234567", "+201001234567")]      // the Egyptian mobile typed locally
    [InlineData("1001234567", "+201001234567")]       // the same, with the trunk 0 dropped
    [InlineData("201001234567", "+201001234567")]     // the full number without the +
    [InlineData("  0100 123 4567  ", "+201001234567")]
    [InlineData("+20 2 3456 7890", "+20234567890")]   // an Egyptian landline, written in full
    [InlineData("+44 7700 900123", "+447700900123")]  // another country, written in full
    [InlineData("+1 (415) 555-0123", "+14155550123")]
    [InlineData("+966 50 123 4567", "+966501234567")]
    [InlineData("+971 50 123 4567", "+971501234567")]
    [InlineData("+90 532 123 4567", "+905321234567")]
    public void A_Number_Is_Normalised_To_E164(string input, string expected)
    {
        Assert.Equal(expected, PhoneNumbers.Normalize(input));
    }

    [Fact]
    public void Arabic_Indic_Digits_Are_Digits()
    {
        // ٠١٠٠١٢٣٤٥٦٧ typed on an Arabic keyboard is the same mobile as 01001234567.
        Assert.Equal("+201001234567", PhoneNumbers.Normalize("٠١٠٠١٢٣٤٥٦٧"));
    }

    [Theory]
    [InlineData("0123456789")]        // an Egyptian landline typed locally: ambiguous, so refused
    [InlineData("07911123456")]       // a UK mobile typed locally: refused, not padded with +20
    [InlineData("12345")]             // too short to be dialable anywhere
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    [InlineData("not a number")]
    [InlineData("12ab34567")]
    [InlineData("++201001234567")]
    public void A_Number_That_Cannot_Be_Dialled_Is_Refused(string? input)
    {
        Assert.Null(PhoneNumbers.Normalize(input));
        Assert.False(PhoneNumbers.TryNormalize(input, out _, out var problem));
        Assert.False(string.IsNullOrWhiteSpace(problem));
    }

    [Theory]
    [InlineData("+20 100 123")]           // six digits after the Egyptian country code
    [InlineData("+20 0000 000 000")]      // a national number never starts with 0
    [InlineData("+20 100 123 45678")]     // eleven digits after the Egyptian country code
    [InlineData("+971 12 345")]           // five digits after the UAE country code
    [InlineData("+44 12345678901234")]    // sixteen digits: longer than E.164 allows
    [InlineData("+999 123456789")]        // not a country code
    public void A_Number_That_Cannot_Exist_In_Its_Country_Is_Refused(string input)
    {
        Assert.False(PhoneNumbers.TryNormalize(input, out var e164, out var problem));
        Assert.Null(e164);
        Assert.False(string.IsNullOrWhiteSpace(problem));
    }

    [Fact]
    public void The_Problem_Names_The_Country_When_The_Length_Is_Wrong()
    {
        Assert.False(PhoneNumbers.TryNormalize("+966 50 123 45678", out _, out var problem));
        Assert.Contains("Saudi Arabia", problem);
    }

    [Fact]
    public void The_Problem_Asks_For_A_Country_Code_When_A_Trunk_Zero_Is_Ambiguous()
    {
        Assert.False(PhoneNumbers.TryNormalize("07911123456", out _, out var problem));
        Assert.Contains("country code", problem);
    }
}
