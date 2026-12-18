using System.Text.RegularExpressions;

namespace Azbakeya.Domain.Users;

/// <summary>
/// The two ways a buyer reaches a seller, and the one shape each of them is stored in.
///
/// Both values used to be free text. A number typed as "0100 123 4567" produced a wa.me link that
/// opened nothing, and a Facebook value typed as a full URL produced "https://https://facebook.com".
/// Everything that writes these columns goes through here first, and the database keeps the shape
/// with a check constraint (006_seller_contact.sql), so the link builders can trust the value.
///
///   whatsapp_number  "+201012345678"                   (E.164: '+', country code, 8-15 digits)
///   facebook_url     "https://www.facebook.com/handle" (one canonical profile URL)
/// </summary>
public static partial class ContactLinks
{
    /// <summary>Egypt. A local number typed as 01012345678 is read as an Egyptian mobile.</summary>
    public const string DefaultCountryCode = "20";

    public const string WhatsAppHost = "https://wa.me/";
    public const string FacebookRoot = "https://www.facebook.com/";

    [GeneratedRegex(@"^\+[1-9][0-9]{7,14}$")]
    private static partial Regex E164();

    [GeneratedRegex(@"^https://www\.facebook\.com/[A-Za-z0-9._%/?=&-]+$")]
    private static partial Regex FacebookCanonical();

    [GeneratedRegex(@"^(www\.|m\.|web\.|mbasic\.)?(facebook\.com|fb\.com|m\.me)/", RegexOptions.IgnoreCase)]
    private static partial Regex FacebookHostPrefix();

    [GeneratedRegex(@"^[A-Za-z0-9._%?=&/-]+$")]
    private static partial Regex FacebookPath();

    /// <summary>
    /// A dialable international number, or null. Accepts "+20 100 123 4567", "00201001234567",
    /// "01001234567" and "1001234567" for the same Egyptian mobile, and any other country code
    /// written in full. Returns null for anything a wa.me link could not open.
    /// </summary>
    public static string? NormalizeWhatsApp(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var digits = new string(raw.Where(char.IsAsciiDigit).ToArray());
        if (digits.Length == 0) return null;

        if (digits.StartsWith("00", StringComparison.Ordinal))
        {
            digits = digits[2..];
        }
        else if (digits[0] == '0')
        {
            // An Egyptian mobile typed the local way: 0 + 10 digits. Anything else that starts
            // with a trunk 0 is ambiguous, so it is refused rather than guessed at.
            if (digits.Length == 11) digits = DefaultCountryCode + digits[1..];
        }
        else if (digits.Length == 10 && digits[0] == '1' && digits[1] is '0' or '1' or '2' or '5')
        {
            // The same mobile with the trunk 0 dropped: 1001234567.
            digits = DefaultCountryCode + digits;
        }

        var candidate = "+" + digits;
        return E164().IsMatch(candidate) ? candidate : null;
    }

    /// <summary>
    /// One canonical Facebook profile URL, or null. Accepts a full URL on facebook.com, fb.com or
    /// m.me (with or without the scheme), a bare "facebook.com/handle", "@handle", and a bare
    /// "handle". Anything pointing at another site is refused rather than rewritten.
    /// </summary>
    public static string? NormalizeFacebook(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var value = raw.Trim();

        string url;
        if (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            url = value;
        }
        else if (FacebookHostPrefix().IsMatch(value))
        {
            url = "https://" + value;
        }
        else
        {
            // A bare handle. A value that looks like another site's address is not a handle.
            var handle = value.TrimStart('@').Trim('/');
            if (!FacebookPath().IsMatch(handle)) return null;
            if (handle.Contains('.') && handle.Split('/')[0].EndsWith(".com", StringComparison.OrdinalIgnoreCase))
                return null;
            url = FacebookRoot + handle;
        }

        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return null;
        if (uri.Scheme is not ("http" or "https")) return null;
        if (!IsFacebookHost(uri.Host)) return null;

        var path = uri.PathAndQuery.Trim('/');
        if (path.Length == 0 || path.Length > 200) return null;
        if (!FacebookPath().IsMatch(path)) return null;

        var canonical = FacebookRoot + path;
        return FacebookCanonical().IsMatch(canonical) ? canonical : null;
    }

    /// <summary>The WhatsApp link a buyer's button opens, with the message already written.</summary>
    public static string? WhatsAppLink(string? rawNumber, string? message = null)
    {
        var number = NormalizeWhatsApp(rawNumber);
        if (number is null) return null;

        var digits = number[1..];
        return string.IsNullOrWhiteSpace(message)
            ? WhatsAppHost + digits
            : $"{WhatsAppHost}{digits}?text={Uri.EscapeDataString(message)}";
    }

    private static bool IsFacebookHost(string host) =>
        host.Equals("facebook.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("www.facebook.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("m.facebook.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("web.facebook.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("mbasic.facebook.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("fb.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("m.me", StringComparison.OrdinalIgnoreCase);
}
