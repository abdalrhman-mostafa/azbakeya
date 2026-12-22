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

    [Fact]
    public void An_arabic_email_tells_the_client_its_direction_before_it_renders()
    {
        var copy = Build("ar");
        Assert.Contains("<html lang=\"ar\" dir=\"rtl\">", copy.HtmlBody);
        Assert.Contains("<body dir=\"rtl\"", copy.HtmlBody);
        Assert.Contains("text-align:right", copy.HtmlBody);
    }

    [Fact]
    public void An_english_email_says_left_to_right()
    {
        var copy = Build("en");
        Assert.Contains("<html lang=\"en\" dir=\"ltr\">", copy.HtmlBody);
        Assert.Contains("text-align:left", copy.HtmlBody);
    }

    [Fact]
    public void The_link_is_written_out_for_a_client_that_shows_no_html()
    {
        var copy = Build("ar");
        // The plain-text body carries the address on its own line, so a text-only client can click
        // it even though it has no anchor to click.
        Assert.Contains("https://azbakeya.com/ar/books/1", copy.TextBody);
        Assert.Contains("<a href=\"https://azbakeya.com/ar/books/1\">", copy.HtmlBody);
    }

    [Theory]
    [InlineData("ar", "https://azbakeya.com/ar/books/1")]
    [InlineData("en", "https://azbakeya.com/books/1")]
    public void The_link_opens_the_reader_s_language(string language, string expected) =>
        Assert.Contains(expected, Build(language).TextBody);
}
