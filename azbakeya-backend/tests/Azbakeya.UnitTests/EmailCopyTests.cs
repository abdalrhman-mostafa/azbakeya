using Azbakeya.Infrastructure.Email;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// An email reads the language on the account, and its link opens a page in that language. Both are
/// decided here, so no caller can send an Arabic reader an English page by accident.
/// </summary>
public sealed class EmailCopyTests
{
    private static EmailCopy Build(string? language) => EmailCopy.Build(
        language,
        "Your listing is published",
        "Your listing is live.",
        "عرضك نُشر",
        "عرضك نُشر.",
        "Open the listing",
        EmailCopy.Link("https://azbakeya.com", language, "/books/1"),
        "افتح العرض");

    [Fact]
    public void An_arabic_account_reads_arabic_with_the_arabic_signature()
    {
        var copy = Build("ar");
        Assert.Equal("عرضك نُشر", copy.Subject);
        Assert.Contains("عرضك نُشر.", copy.TextBody);
        Assert.Contains(EmailCopy.SignatureArabic, copy.TextBody);
        Assert.DoesNotContain(EmailCopy.SignatureEnglish, copy.TextBody);
    }

    [Fact]
    public void An_english_account_reads_english_with_the_english_signature()
    {
        var copy = Build("en");
        Assert.Equal("Your listing is published", copy.Subject);
        Assert.Contains(EmailCopy.SignatureEnglish, copy.TextBody);
        Assert.DoesNotContain(EmailCopy.SignatureArabic, copy.TextBody);
    }

    [Fact]
    public void An_account_with_no_language_reads_english()
    {
        Assert.Equal("en", EmailCopy.IsArabic(null) ? "ar" : "en");
        Assert.Contains(EmailCopy.SignatureEnglish, Build(null).TextBody);
    }

    [Theory]
    [InlineData("ar", "https://azbakeya.com/ar/books/1")]
    [InlineData("en", "https://azbakeya.com/books/1")]
    public void The_link_opens_the_reader_s_language(string language, string expected) =>
        Assert.Contains(expected, Build(language).TextBody);
}
