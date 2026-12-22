using Azbakeya.Modules.Auth;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The language an account reads in decides the language of every email it receives, so the value
/// that reaches the database is settled in one place rather than at each caller.
/// </summary>
public sealed class LanguagePreferenceTests
{
    [Theory]
    [InlineData("ar", "ar")]
    [InlineData("AR", "ar")]
    [InlineData(" ar ", "ar")]
    public void Arabic_is_stored_as_ar(string given, string expected) =>
        Assert.Equal(expected, AuthService.NormaliseLanguage(given));

    [Theory]
    [InlineData("en")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("fr")]
    public void Anything_else_is_english(string? given) =>
        Assert.Equal("en", AuthService.NormaliseLanguage(given));
}
