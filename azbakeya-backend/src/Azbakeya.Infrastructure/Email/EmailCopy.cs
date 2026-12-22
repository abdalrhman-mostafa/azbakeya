namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// One email in the language its reader reads.
///
/// The account carries that language, so a message never changes language because of the page that
/// happened to trigger it. The words are the copy deck's, the signature says what the sender is,
/// and every link lands on a page in the reader's language.
/// </summary>
public sealed record EmailCopy(string Subject, string TextBody, string HtmlBody)
{
    public const string SignatureArabic = "أزبكية — سوق الكتب المستعملة في القاهرة";
    public const string SignatureEnglish = "Azbakeya — Cairo's second-hand book market";

    /// <summary>True for the Arabic reader. Anything else reads English, which is the default.</summary>
    public static bool IsArabic(string? language) =>
        string.Equals(language, "ar", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The site in the reader's language: an Arabic reader's links open Arabic pages, and a page
    /// that has no Arabic twin stays where it is.
    /// </summary>
    public static string Link(string site, string? language, string path) =>
        IsArabic(language) ? $"{site}/ar{path}" : $"{site}{path}";

    public static EmailCopy Build(string? language, string subjectEn, string bodyEn, string subjectAr,
        string bodyAr, string? actionLabelEn = null, string? actionUrl = null, string? actionLabelAr = null)
    {
        var arabic = IsArabic(language);
        var subject = arabic ? subjectAr : subjectEn;
        var body = arabic ? bodyAr : bodyEn;
        var signature = arabic ? SignatureArabic : SignatureEnglish;
        var actionLabel = arabic ? actionLabelAr : actionLabelEn;

        var text = actionUrl is null || actionLabel is null
            ? $"{body}\n\n{signature}"
            : $"{body}\n\n{actionLabel}:\n{actionUrl}\n\n{signature}";

        var direction = arabic ? " dir=\"rtl\"" : "";
        var html = actionUrl is null || actionLabel is null
            ? $"<div{direction}><p>{body}</p><p>{signature}</p></div>"
            : $"<div{direction}><p>{body}</p><p><a href=\"{actionUrl}\">{actionLabel}</a></p><p>{signature}</p></div>";

        return new EmailCopy(subject, text, html);
    }
}
