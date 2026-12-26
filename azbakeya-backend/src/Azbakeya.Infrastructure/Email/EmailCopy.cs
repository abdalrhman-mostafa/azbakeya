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
    // The site says Egypt, not Cairo: the shops are in Cairo, the readers are not. A signature is
    // the one line every email carries, so it is the one that has to match the site.
    public const string SignatureArabic = "أزبكية — سوق الكتب المستعملة في مصر";
    public const string SignatureEnglish = "Azbakeya — Egypt's second-hand book market";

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

        // A mail client lays out a message before it reads a word of it, so the direction has to be
        // on the document and on the body, not on one element inside it: an Arabic email laid out
        // left to right is the same fault as a page that does.
        var lang = arabic ? "ar" : "en";
        var dir = arabic ? "rtl" : "ltr";
        var align = arabic ? "right" : "left";
        var paragraphs = actionUrl is null || actionLabel is null
            ? $"<p>{body}</p>"
            : $"<p>{body}</p><p><a href=\"{actionUrl}\">{actionLabel}</a><br /><span>{actionUrl}</span></p>";
        var html =
            $"<!doctype html><html lang=\"{lang}\" dir=\"{dir}\"><head><meta charset=\"utf-8\" />" +
            $"<meta name=\"viewport\" content=\"width=device-width\" /></head>" +
            $"<body dir=\"{dir}\" style=\"text-align:{align};font-family:system-ui,-apple-system,'Segoe UI',sans-serif;" +
            $"font-size:16px;line-height:1.6;margin:0;padding:24px\">{paragraphs}<p>{signature}</p></body></html>";

        return new EmailCopy(subject, text, html);
    }
}
