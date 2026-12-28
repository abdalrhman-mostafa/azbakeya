using System.Globalization;
using System.Text;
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
    public const string DefaultCountryCode = PhoneNumbers.DefaultCountryCode;

    public const string WhatsAppHost = "https://wa.me/";
    public const string FacebookRoot = "https://www.facebook.com/";

    /// <summary>
    /// The one shape the facebook_url column keeps. The database enforces the same expression
    /// (006_seller_contact.sql), so nothing that fails it here is ever written.
    /// </summary>
    [GeneratedRegex(@"^https://www\.facebook\.com/[A-Za-z0-9._%/?=&-]+$")]
    private static partial Regex FacebookCanonical();

    [GeneratedRegex(@"^(www\.|m\.|web\.|mbasic\.)?(facebook\.com|fb\.com|fb\.me|m\.me)/", RegexOptions.IgnoreCase)]
    private static partial Regex FacebookHostPrefix();

    /// <summary>
    /// A handle: letters in any script (a seller types their name in Arabic), Arabic-Indic or Latin
    /// digits, dots, dashes and underscores. The path is decoded before this runs, so a literal '%'
    /// or '/' is not a handle.
    /// </summary>
    [GeneratedRegex(@"^[\p{L}\p{Nd}._-]{1,100}$")]
    private static partial Regex FacebookHandle();

    /// <summary>A value ending in a domain suffix is an address on another site, not a handle.</summary>
    [GeneratedRegex(@"\.(com|net|org|me|io|co|eg|info|biz|app|dev|site|online|link|ly)$", RegexOptions.IgnoreCase)]
    private static partial Regex OtherSiteEnding();

    /// <summary>
    /// The single-segment paths Facebook keeps for its own pages. None of them is a seller's
    /// profile, so each one is refused rather than turned into "https://www.facebook.com/groups".
    /// </summary>
    private static readonly HashSet<string> ReservedFacebookPaths = new(StringComparer.OrdinalIgnoreCase)
    {
        "about", "ads", "ajax", "api", "bookmarks", "business", "careers", "checkpoint", "connect",
        "dialog", "events", "feeds", "friends", "fundraisers", "gaming", "groups", "hashtag", "help",
        "home.php", "jobs", "legal", "l.php", "login", "login.php", "marketplace", "media", "memories",
        "messages", "notes", "notifications", "p", "pages", "payments", "permalink.php", "photo",
        "photo.php", "photos", "plugins", "policies", "privacy", "profile.php", "public", "r.php",
        "recover", "reg", "reel", "reels", "saved", "search", "settings", "share", "share.php",
        "sharer", "sharer.php", "stories", "story.php", "terms", "tr", "video", "videos", "watch",
    };

    private static readonly string[] FacebookRootDomains = ["facebook.com", "fb.com", "fb.me", "m.me"];

    private static readonly string[] FacebookSubdomains = ["www.", "m.", "web.", "mbasic.", "mobile."];

    /// <summary>
    /// A dialable international number, or null. Accepts "+20 100 123 4567", "00201001234567",
    /// "01001234567" and "1001234567" for the same Egyptian mobile, and any other country code
    /// written in full. Returns null for anything a wa.me link could not open.
    ///
    /// The rules live in <see cref="PhoneNumbers"/>, which registration uses too, so a number saved
    /// from the sell form and one typed at sign-up are the same shape.
    /// </summary>
    public static string? NormalizeWhatsApp(string? raw) => PhoneNumbers.Normalize(raw);

    /// <summary>
    /// One canonical Facebook profile URL, or null. Accepts a profile on facebook.com, fb.com,
    /// fb.me or m.me, with or without the scheme, on the www, m, web or mbasic host, with a trailing
    /// slash or a query string, written as "@handle" or as a bare handle, and in either the numeric
    /// "profile.php?id=" form or a handle in Arabic or Latin letters. Anything pointing at another
    /// site, and anything that is not a profile - a bare domain, a post, a photo, a reel, a group, a
    /// share link - is refused rather than rewritten into a wrong profile.
    /// </summary>
    /// <summary>The one shape the instagram_handle column keeps.</summary>
    public const string InstagramRoot = "https://www.instagram.com/";

    /// <summary>
    /// "nour", "@nour", "instagram.com/nour" and "https://www.instagram.com/nour/" all become one
    /// canonical link. Instagram's own rule for a username is letters, digits, dots and underscores,
    /// up to thirty, and not starting or ending with a dot - so the same rule is the guard here. A
    /// value that names another site returns null rather than being turned into an Instagram link
    /// that goes nowhere.
    /// </summary>
    public static string? NormalizeInstagram(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var value = raw.Trim();
        string handle;

        if (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("www.instagram.com/", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("instagram.com/", StringComparison.OrdinalIgnoreCase))
        {
            var url = value.Contains("://", StringComparison.Ordinal) ? value : "https://" + value;
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return null;
            if (uri.Scheme is not ("http" or "https")) return null;
            var host = uri.Host.ToLowerInvariant();
            if (host is not ("instagram.com" or "www.instagram.com" or "m.instagram.com")) return null;
            handle = uri.GetComponents(UriComponents.Path, UriFormat.Unescaped).Trim('/');
            if (handle.Contains('/')) return null;
        }
        else
        {
            handle = value.TrimStart('@').Trim('/');
            if (OtherSiteEnding().IsMatch(handle)) return null;
        }

        if (!InstagramHandle().IsMatch(handle)) return null;
        if (handle.StartsWith('.') || handle.EndsWith('.')) return null;
        return InstagramRoot + handle;
    }

    [GeneratedRegex(@"^[A-Za-z0-9._]{1,30}$")]
    private static partial Regex InstagramHandle();

    /// <summary>The one shape the tiktok_handle column keeps.</summary>
    public const string TikTokRoot = "https://www.tiktok.com/@";

    /// <summary>
    /// A TikTok profile, in the one shape the column keeps: "https://www.tiktok.com/@nour".
    /// Accepts "nour", "@nour", "tiktok.com/@nour" and the full link, and refuses a link to a
    /// video (vm.tiktok.com, /t/...), a post or another site rather than turning it into a profile
    /// that does not exist. TikTok's own rule for a username is letters, digits, dots and
    /// underscores, up to twenty-four characters.
    /// </summary>
    public static string? NormalizeTikTok(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var value = raw.Trim();
        string handle;

        if (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("www.tiktok.com/", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("tiktok.com/", StringComparison.OrdinalIgnoreCase))
        {
            var url = value.Contains("://", StringComparison.Ordinal) ? value : "https://" + value;
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return null;
            if (uri.Scheme is not ("http" or "https")) return null;
            var host = uri.Host.ToLowerInvariant();
            if (host is not ("tiktok.com" or "www.tiktok.com" or "m.tiktok.com")) return null;
            handle = uri.GetComponents(UriComponents.Path, UriFormat.Unescaped).Trim('/');
            if (!handle.StartsWith('@')) return null;
            handle = handle[1..];
            if (handle.Contains('/')) return null;
        }
        else
        {
            handle = value.TrimStart('@').Trim('/');
            if (OtherSiteEnding().IsMatch(handle)) return null;
        }

        if (!TikTokHandle().IsMatch(handle)) return null;
        return TikTokRoot + handle;
    }

    [GeneratedRegex(@"^[A-Za-z0-9._]{1,24}$")]
    private static partial Regex TikTokHandle();

    /// <summary>Long enough for a shop's address with a path; short enough for a column a page prints.</summary>
    public const int WebsiteMaxLength = 200;

    /// <summary>
    /// The seller's own site, in the one shape the column keeps: "https://shop.example.com", with a
    /// path and a query kept as they were written.
    ///
    /// "example.com", "www.example.com" and "https://example.com/" all become the same value. An
    /// "http://" address is stored as "https://" because every browser tries the secure one first;
    /// a shop whose site truly has no certificate is rare enough that a broken-looking link is
    /// worse than a redirected one. Anything that is not an address on a named host - a script, a
    /// mailto, a bare word, a host with no dot, a URL carrying a username and password - is refused
    /// rather than stored in a column the site renders as a link.
    /// </summary>
    public static string? NormalizeWebsite(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var value = raw.Trim();
        // Refuse before Uri sees anything long: a value this long is not a shop's address.
        if (value.Length > WebsiteMaxLength * 2) return null;

        if (!value.Contains("://", StringComparison.Ordinal))
            value = "https://" + value;

        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri)) return null;
        if (uri.Scheme is not ("http" or "https")) return null;
        // A credential in a public column would be published on the store page.
        if (!string.IsNullOrEmpty(uri.UserInfo)) return null;
        // A port that is not the scheme's own would be dropped by the canonical form, which would
        // silently point at a different service.
        if (!uri.IsDefaultPort) return null;
        if (!WebsiteHost().IsMatch(uri.Host)) return null;

        var path = uri.GetComponents(UriComponents.PathAndQuery, UriFormat.UriEscaped).TrimStart('/');
        var canonical = "https://" + uri.Host.ToLowerInvariant() + (path.Length == 0 ? string.Empty : "/" + path);

        return canonical.Length <= WebsiteMaxLength && WebsiteShape().IsMatch(canonical) ? canonical : null;
    }

    /// <summary>A host that is a name: at least one dot, a letter-only top level, no underscores.</summary>
    [GeneratedRegex(@"^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$")]
    private static partial Regex WebsiteHost();

    /// <summary>
    /// The stored shape, the same expression 038_profile_platform_links.sql puts on the column, so
    /// nothing this class returns can fail the database's own check.
    /// </summary>
    [GeneratedRegex(@"^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}([/?#]\S*)?$")]
    private static partial Regex WebsiteShape();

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
            // A bare handle. A value shaped like an address on another site is not a handle:
            // "example.com/nour" and "instagram.com/nour" are refused, not read as a profile.
            var handle = value.TrimStart('@').Trim('/');
            if (handle.Length == 0 || handle.Contains('/')) return null;
            if (OtherSiteEnding().IsMatch(handle)) return null;
            url = FacebookRoot + handle;
        }

        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return null;
        if (uri.Scheme is not ("http" or "https")) return null;
        if (!IsFacebookHost(uri.Host)) return null;

        var path = uri.GetComponents(UriComponents.Path, UriFormat.Unescaped).Trim('/');
        if (path.Length is 0 or > 200) return null;

        string canonical;
        if (path.Equals("profile.php", StringComparison.OrdinalIgnoreCase))
        {
            // The numeric form is a profile, but only with its id: "profile.php" alone is a page.
            var id = ProfileId(uri.Query);
            if (id is null) return null;
            canonical = FacebookRoot + "profile.php?id=" + id;
        }
        else
        {
            // A handle is one segment. "handle/posts/123", "pages/Name/123" and "share/xyz" point
            // at something that is not the profile, so they are refused rather than trimmed.
            if (path.Contains('/')) return null;
            if (!FacebookHandle().IsMatch(path)) return null;
            if (ReservedFacebookPaths.Contains(path)) return null;
            canonical = FacebookRoot + EscapeHandle(path);
        }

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

    /// <summary>The numeric id in a "profile.php?id=..." query, or null when there is not one.</summary>
    private static string? ProfileId(string query)
    {
        foreach (var pair in query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var parts = pair.Split('=', 2);
            if (parts.Length != 2) continue;
            if (!parts[0].Equals("id", StringComparison.OrdinalIgnoreCase)) continue;

            var id = parts[1];
            return id.Length is > 0 and <= 20 && id.All(char.IsAsciiDigit) ? id : null;
        }

        return null;
    }

    /// <summary>
    /// A handle written the way the column keeps it: ASCII letters, digits, dots, dashes and
    /// underscores stay as they are, and everything else - an Arabic letter, an Arabic-Indic digit -
    /// becomes an uppercase UTF-8 percent-escape. That is what makes "أحمد" and
    /// "%D8%A3%D8%AD%D9%85%D8%AF" the same stored profile.
    /// </summary>
    private static string EscapeHandle(string handle)
    {
        var builder = new StringBuilder(handle.Length);

        foreach (var b in Encoding.UTF8.GetBytes(handle))
        {
            var c = (char)b;
            if (b < 0x80 && (char.IsAsciiLetterOrDigit(c) || c is '.' or '_' or '-'))
            {
                builder.Append(c);
            }
            else
            {
                builder.Append('%').Append(b.ToString("X2", CultureInfo.InvariantCulture));
            }
        }

        return builder.ToString();
    }

    private static bool IsFacebookHost(string host)
    {
        var name = host.TrimEnd('.').ToLowerInvariant();
        if (FacebookRootDomains.Contains(name)) return true;

        foreach (var subdomain in FacebookSubdomains)
        {
            if (!name.StartsWith(subdomain, StringComparison.Ordinal)) continue;
            if (name.Length <= subdomain.Length) continue;
            if (FacebookRootDomains.Contains(name[subdomain.Length..])) return true;
        }

        return false;
    }
}
