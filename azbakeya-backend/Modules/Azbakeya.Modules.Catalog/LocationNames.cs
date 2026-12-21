using System.Globalization;
using System.Text;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// Matching a place name a person typed against the names in the database.
///
/// The seed spells districts with their administrative prefix ("قسم عابدين", "قسم أول مدينة نصر")
/// and a seller or a sheet writes the plain name ("عابدين", "مدينة نصر"). Arabic also lets the same
/// word be written several ways: أ/إ/آ for ا, ة for ه, ى for ي, optional diacritics, and a tatweel
/// anywhere. Comparing the raw strings therefore fails on names that are the same name.
/// </summary>
public static class LocationNames
{
    private static readonly string[] Prefixes = { "قسم", "حي", "مركز", "مدينة", "منطقة" };

    /// <summary>The name with everything that may be spelled differently taken out.</summary>
    public static string Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;

        var text = raw.Trim();
        var builder = new StringBuilder(text.Length);

        foreach (var character in text.Normalize(NormalizationForm.FormC))
        {
            switch (character)
            {
                // Diacritics and the elongation mark carry no meaning in a place name.
                case >= '\u064B' and <= '\u0652':
                case '\u0640':
                    continue;
                case 'أ' or 'إ' or 'آ':
                    builder.Append('ا');
                    continue;
                case 'ى':
                    builder.Append('ي');
                    continue;
                case 'ة':
                    builder.Append('ه');
                    continue;
                default:
                    builder.Append(character);
                    continue;
            }
        }

        // Collapse runs of whitespace so "قسم  عابدين" and "قسم عابدين" are one string.
        return string.Join(' ', builder.ToString()
            .Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
    }

    private static string WithoutPrefix(string normalized)
    {
        foreach (var prefix in Prefixes)
        {
            if (normalized.StartsWith(prefix + " ", StringComparison.Ordinal))
                return normalized[(prefix.Length + 1)..].Trim();
        }
        return normalized;
    }

    /// <summary>
    /// True when the typed name is the stored one, or the same name without its administrative
    /// prefix, or a stored name that contains the typed one ("مدينة نصر" against "قسم أول مدينة نصر").
    /// </summary>
    public static bool Matches(string? typed, string? stored)
    {
        var wanted = Normalize(typed);
        if (wanted.Length == 0) return false;

        var candidate = Normalize(stored);
        if (candidate.Length == 0) return false;

        if (candidate == wanted) return true;
        if (WithoutPrefix(candidate) == WithoutPrefix(wanted)) return true;

        return candidate.Contains(wanted, StringComparison.Ordinal)
               || wanted.Contains(candidate, StringComparison.Ordinal);
    }

    /// <summary>The best match for a typed name among candidates, or the default when none fits.</summary>
    public static T? Find<T>(string? typed, IEnumerable<T> candidates, Func<T, string?> name) where T : class
    {
        var wanted = Normalize(typed);
        if (wanted.Length == 0) return null;

        var all = candidates.ToList();

        // Exact first, then the prefix-stripped form, then a contained name: the order matters,
        // because "مدينة نصر" is contained in two districts and the plain name must not win over an
        // exact one when both exist.
        return all.FirstOrDefault(item => Normalize(name(item)) == wanted)
               ?? all.FirstOrDefault(item => WithoutPrefix(Normalize(name(item))) == WithoutPrefix(wanted))
               ?? all.FirstOrDefault(item => Matches(typed, name(item)));
    }

    /// <summary>True for a string that has Arabic letters in it, which decides which column to try first.</summary>
    public static bool LooksArabic(string? raw) =>
        raw is not null && raw.Any(character => character is >= '\u0600' and <= '\u06FF');
}
