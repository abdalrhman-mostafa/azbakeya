using System.Text;

namespace Azbakeya.Domain.Catalog;

/// <summary>
/// How a multi-book request reads inside the thread it opens.
///
/// The request is a message, not a row of its own: the seller answers it in the same thread, the
/// books stay linked where the seller can open them, and a book that is taken after the request was
/// sent is still visibly the book that was asked about. A table of requests and items would have to
/// be kept in step with the thread and with the shelf, and the thread is the thing both sides read.
/// </summary>
public static class RequestList
{
    /// <summary>Enough for a stack of books one person carries, and short enough for one message.</summary>
    public const int MaxBooks = 20;

    public sealed record Line(string Title, string? Price, string Url);

    public static string Format(IReadOnlyList<Line> lines, string? locale)
    {
        var ar = string.Equals(locale, "ar", StringComparison.OrdinalIgnoreCase);
        var text = new StringBuilder();

        // The Arabic here is written for this message and is not the user's wording: "طلب على الكتب
        // دي" and the closing line.
        text.AppendLine(ar ? "طلب على الكتب دي:" : "A request for these books:");

        for (var i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            text.Append(i + 1).Append(". ").Append(line.Title);
            if (!string.IsNullOrWhiteSpace(line.Price)) text.Append(" — ").Append(line.Price.Trim());
            text.AppendLine();
            text.Append("   ").AppendLine(line.Url);
        }

        text.Append(ar
            ? "كل كتاب بلينكه. قولّي المتاح إيه والسعر النهائي."
            : "Each book is linked. Tell me what is available and the final price.");

        return text.ToString();
    }
}
