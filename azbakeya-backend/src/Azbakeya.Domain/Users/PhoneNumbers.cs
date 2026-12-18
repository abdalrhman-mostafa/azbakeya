using System.Text;
using System.Text.RegularExpressions;

namespace Azbakeya.Domain.Users;

/// <summary>
/// The one place a phone number becomes E.164: '+', a country code, then the national number, 8 to
/// 15 digits in all.
///
/// Account creation used to pad anything short with "+20", so "+44 7700 900123" became
/// "+20+44 7700 900123" and a London number was stored as a broken Egyptian one. Here a leading '+'
/// or '00' is honoured as the country code the person wrote, a local Egyptian mobile (01012345678,
/// 1001234567) is read as Egyptian, and anything else that starts with a trunk 0 is refused rather
/// than guessed at. A number whose length or shape cannot exist in its own country is refused too,
/// instead of being padded into something that looks valid.
///
/// The seller contact links (ContactLinks.NormalizeWhatsApp) and the registration form both go
/// through this class, so a number typed on either screen ends up in the same shape.
/// </summary>
public static partial class PhoneNumbers
{
    /// <summary>Egypt. A number written the local way is read as an Egyptian number.</summary>
    public const string DefaultCountryCode = "20";

    public const int MinDigits = 8;
    public const int MaxDigits = 15;

    /// <summary>An Egyptian mobile written locally: 01012345678.</summary>
    [GeneratedRegex(@"^01[0125][0-9]{8}$")]
    private static partial Regex EgyptianMobileLocal();

    /// <summary>The same mobile with the trunk 0 dropped: 1001234567.</summary>
    [GeneratedRegex(@"^1[0125][0-9]{8}$")]
    private static partial Regex EgyptianMobileWithoutTrunk();

    /// <summary>
    /// An Egyptian national number: a mobile (1 followed by 0, 1, 2 or 5 and eight digits) or a
    /// landline, which starts with 2 to 9 and has eight or nine digits after the country code.
    /// </summary>
    [GeneratedRegex(@"^(1[0125][0-9]{8}|[2-9][0-9]{8,9})$")]
    private static partial Regex EgyptianNational();

    /// <summary>ITU country codes of one digit. Longer codes are tried first only after these.</summary>
    private static readonly HashSet<string> OneDigitCodes = new(StringComparer.Ordinal) { "1", "7" };

    private static readonly HashSet<string> TwoDigitCodes = new(StringComparer.Ordinal)
    {
        "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46",
        "47", "48", "49", "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63",
        "64", "65", "66", "81", "82", "84", "86", "90", "91", "92", "93", "94", "95", "98",
    };

    private static readonly HashSet<string> ThreeDigitCodes = new(StringComparer.Ordinal)
    {
        "211", "212", "213", "216", "218", "220", "221", "222", "223", "224", "225", "226", "227",
        "228", "229", "230", "231", "232", "233", "234", "235", "236", "237", "238", "239", "240",
        "241", "242", "243", "244", "245", "246", "247", "248", "249", "250", "251", "252", "253",
        "254", "255", "256", "257", "258", "260", "261", "262", "263", "264", "265", "266", "267",
        "268", "269", "290", "291", "297", "298", "299", "350", "351", "352", "353", "354", "355",
        "356", "357", "358", "359", "370", "371", "372", "373", "374", "375", "376", "377", "378",
        "379", "380", "381", "382", "383", "385", "386", "387", "389", "420", "421", "423", "500",
        "501", "502", "503", "504", "505", "506", "507", "508", "509", "590", "591", "592", "593",
        "594", "595", "596", "597", "598", "599", "670", "672", "673", "674", "675", "676", "677",
        "678", "679", "680", "681", "682", "683", "685", "686", "687", "688", "689", "690", "691",
        "692", "850", "852", "853", "855", "856", "880", "886", "960", "961", "962", "963", "964",
        "965", "966", "967", "968", "970", "971", "972", "973", "974", "975", "976", "977", "992",
        "993", "994", "995", "996", "998",
    };

    /// <summary>
    /// How many digits the national number has in the countries a seller here is likely to be in.
    /// A code that is not listed is still accepted, with only the E.164 length and leading-digit
    /// checks applied; a code that is listed and does not fit is refused.
    /// </summary>
    private static readonly Dictionary<string, (int Min, int Max)> NationalLengths = new(StringComparer.Ordinal)
    {
        ["1"] = (10, 10),      // United States, Canada
        ["7"] = (10, 10),      // Russia, Kazakhstan
        ["20"] = (9, 10),      // Egypt: mobile 10, landline 9 or 10
        ["27"] = (9, 9),       // South Africa
        ["30"] = (10, 10),     // Greece
        ["31"] = (9, 9),       // Netherlands
        ["32"] = (8, 9),       // Belgium
        ["33"] = (9, 9),       // France
        ["34"] = (9, 9),       // Spain
        ["36"] = (9, 9),       // Hungary
        ["39"] = (9, 11),      // Italy
        ["40"] = (9, 9),       // Romania
        ["41"] = (9, 9),       // Switzerland
        ["43"] = (10, 13),     // Austria
        ["44"] = (10, 10),     // United Kingdom
        ["45"] = (8, 8),       // Denmark
        ["46"] = (7, 9),       // Sweden
        ["47"] = (8, 8),       // Norway
        ["48"] = (9, 9),       // Poland
        ["49"] = (10, 11),     // Germany
        ["51"] = (9, 9),       // Peru
        ["52"] = (10, 10),     // Mexico
        ["54"] = (10, 11),     // Argentina
        ["55"] = (10, 11),     // Brazil
        ["56"] = (9, 9),       // Chile
        ["57"] = (10, 10),     // Colombia
        ["58"] = (10, 10),     // Venezuela
        ["60"] = (9, 10),      // Malaysia
        ["61"] = (9, 9),       // Australia
        ["62"] = (9, 11),      // Indonesia
        ["63"] = (10, 10),     // Philippines
        ["64"] = (8, 9),       // New Zealand
        ["65"] = (8, 8),       // Singapore
        ["66"] = (9, 9),       // Thailand
        ["81"] = (10, 10),     // Japan
        ["82"] = (9, 10),      // South Korea
        ["84"] = (9, 10),      // Vietnam
        ["86"] = (11, 11),     // China
        ["90"] = (10, 10),     // Turkey
        ["91"] = (10, 10),     // India
        ["92"] = (10, 10),     // Pakistan
        ["93"] = (9, 9),       // Afghanistan
        ["94"] = (9, 9),       // Sri Lanka
        ["95"] = (8, 10),      // Myanmar
        ["98"] = (10, 10),     // Iran
        ["212"] = (9, 9),      // Morocco
        ["213"] = (9, 9),      // Algeria
        ["216"] = (8, 8),      // Tunisia
        ["218"] = (9, 9),      // Libya
        ["233"] = (9, 9),      // Ghana
        ["234"] = (10, 10),    // Nigeria
        ["249"] = (9, 9),      // Sudan
        ["254"] = (9, 9),      // Kenya
        ["880"] = (10, 10),    // Bangladesh
        ["961"] = (7, 8),      // Lebanon
        ["962"] = (9, 9),      // Jordan
        ["963"] = (9, 9),      // Syria
        ["964"] = (10, 10),    // Iraq
        ["965"] = (8, 8),      // Kuwait
        ["966"] = (9, 9),      // Saudi Arabia
        ["967"] = (9, 9),      // Yemen
        ["968"] = (8, 8),      // Oman
        ["970"] = (9, 9),      // Palestine
        ["971"] = (9, 9),      // United Arab Emirates
        ["972"] = (9, 9),      // Israel
        ["973"] = (8, 8),      // Bahrain
        ["974"] = (8, 8),      // Qatar
    };

    /// <summary>The E.164 number, or null when the input cannot be one.</summary>
    public static string? Normalize(string? raw) => TryNormalize(raw, out var e164, out _) ? e164 : null;

    /// <summary>
    /// The E.164 number, or false with a sentence that says what is wrong, so a form can put it
    /// beside the field.
    /// </summary>
    public static bool TryNormalize(string? raw, out string? e164, out string? problem)
    {
        e164 = null;
        problem = null;

        if (string.IsNullOrWhiteSpace(raw))
        {
            problem = "Enter a phone number.";
            return false;
        }

        var value = raw.Trim();
        if (value.Length > 40)
        {
            problem = "That phone number is too long.";
            return false;
        }

        var digits = new StringBuilder(value.Length);
        var plus = false;

        for (var i = 0; i < value.Length; i++)
        {
            var c = value[i];

            if (c is >= '0' and <= '9')
            {
                digits.Append(c);
                continue;
            }

            // Arabic-Indic digits (٠١٢...) and the extended forms, because a number typed on an
            // Arabic keyboard is a number, not a typo.
            if (c is >= '\u0660' and <= '\u0669')
            {
                digits.Append((char)('0' + (c - '\u0660')));
                continue;
            }

            if (c is >= '\u06F0' and <= '\u06F9')
            {
                digits.Append((char)('0' + (c - '\u06F0')));
                continue;
            }

            if (c is ' ' or '-' or '(' or ')' or '.' or '/' or '\u00A0')
            {
                continue;
            }

            if (c == '+' && i == 0)
            {
                plus = true;
                continue;
            }

            problem = "Use digits, spaces, dashes and a leading + only.";
            return false;
        }

        var d = digits.ToString();
        if (d.Length == 0)
        {
            problem = "Enter a phone number.";
            return false;
        }

        string candidate;

        if (plus)
        {
            // The country code is the one written after the +.
            candidate = d;
        }
        else if (d.StartsWith("00", StringComparison.Ordinal))
        {
            // The international prefix as it is dialled from most of the world.
            candidate = d[2..];
        }
        else if (d[0] == '0')
        {
            // A trunk 0 with no country code. Only the Egyptian mobile shape is unambiguous.
            if (EgyptianMobileLocal().IsMatch(d))
            {
                candidate = DefaultCountryCode + d[1..];
            }
            else
            {
                problem = "Start with + and the country code, for example +20 100 123 4567.";
                return false;
            }
        }
        else if (EgyptianMobileWithoutTrunk().IsMatch(d))
        {
            // The Egyptian mobile with the trunk 0 dropped: 1001234567.
            candidate = DefaultCountryCode + d;
        }
        else if (d.Length >= 10)
        {
            // A full international number typed without the +.
            candidate = d;
        }
        else
        {
            problem = "Include the country code, for example +20 100 123 4567.";
            return false;
        }

        if (candidate[0] == '0' || candidate.Length is < MinDigits or > MaxDigits)
        {
            problem = "That is not a valid international phone number.";
            return false;
        }

        if (!TrySplitCountryCode(candidate, out var code, out var national))
        {
            problem = "That country code is not one we recognise. Check the number and start it with +.";
            return false;
        }

        if (national.Length == 0 || national[0] == '0')
        {
            problem = "That is not a valid phone number for its country.";
            return false;
        }

        if (NationalLengths.TryGetValue(code, out var bounds) &&
            (national.Length < bounds.Min || national.Length > bounds.Max))
        {
            problem = $"That is not a valid phone number for {CountryName(code)}.";
            return false;
        }

        if (code == DefaultCountryCode && !EgyptianNational().IsMatch(national))
        {
            problem = "That is not a valid Egyptian phone number.";
            return false;
        }

        e164 = "+" + candidate;
        return true;
    }

    /// <summary>
    /// The country code at the start of the digits and the national number after it. Country codes
    /// are not prefix-free, so the shortest code that is a real one wins: "20" is Egypt, and the
    /// "2" that starts it is not a code on its own.
    /// </summary>
    private static bool TrySplitCountryCode(string digits, out string code, out string national)
    {
        code = string.Empty;
        national = string.Empty;

        foreach (var length in new[] { 1, 2, 3 })
        {
            if (digits.Length <= length) return false;

            var prefix = digits[..length];
            var known = length switch
            {
                1 => OneDigitCodes.Contains(prefix),
                2 => TwoDigitCodes.Contains(prefix),
                _ => ThreeDigitCodes.Contains(prefix),
            };

            if (!known) continue;

            code = prefix;
            national = digits[length..];
            return true;
        }

        return false;
    }

    private static string CountryName(string code) => code switch
    {
        "1" => "the United States or Canada",
        "7" => "Russia or Kazakhstan",
        "20" => "Egypt",
        "27" => "South Africa",
        "44" => "the United Kingdom",
        "49" => "Germany",
        "90" => "Turkey",
        "91" => "India",
        "92" => "Pakistan",
        "961" => "Lebanon",
        "962" => "Jordan",
        "963" => "Syria",
        "964" => "Iraq",
        "965" => "Kuwait",
        "966" => "Saudi Arabia",
        "967" => "Yemen",
        "968" => "Oman",
        "970" => "Palestine",
        "971" => "the United Arab Emirates",
        "973" => "Bahrain",
        "974" => "Qatar",
        _ => "that country",
    };
}
