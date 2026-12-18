using System.Text.RegularExpressions;
using Azbakeya.Domain.Users;
using Azbakeya.Modules.Auth.Contracts;

namespace Azbakeya.Modules.Auth;

/// <summary>
/// The rules an account has to meet. The sign-up form runs the same checks in lib/validate.ts and
/// lib/phone.ts, but this is the one that decides: a direct call to /api/auth/register gets exactly
/// these rejections, field by field.
/// </summary>
public static partial class AuthValidator
{
    /// <summary>
    /// Letters and marks in any script, so an Arabic name is a name; spaces, an apostrophe, a hyphen
    /// and the dot in "Nour A. Abdelrahman". No digits, no symbols, and it must start with a letter.
    /// </summary>
    [GeneratedRegex(@"^[\p{L}\p{M}][\p{L}\p{M} .'’\-]*$")]
    private static partial Regex NamePattern();

    /// <summary>The part before the @: dot-separated runs of address characters, no empty run.</summary>
    [GeneratedRegex(@"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$")]
    private static partial Regex EmailLocal();

    /// <summary>One label of a domain: letters, digits and inner hyphens.</summary>
    [GeneratedRegex(@"^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$")]
    private static partial Regex DomainLabel();

    /// <summary>A top level domain, including an internationalised one written as punycode.</summary>
    [GeneratedRegex(@"^([A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$", RegexOptions.IgnoreCase)]
    private static partial Regex TopLevelDomain();

    /// <summary>
    /// Addresses that exist to be thrown away. An account on one of these can never receive the
    /// confirmation link or a password reset, so it is refused at sign-up. A local list, not a call
    /// to a third-party service, so it catches the services people actually reach for.
    /// </summary>
    private static readonly HashSet<string> DisposableDomains = new(StringComparer.OrdinalIgnoreCase)
    {
        "10minutemail.com", "20minutemail.com", "burnermail.io", "discard.email", "dispostable.com",
        "emailondeck.com", "fakeinbox.com", "getnada.com", "guerrillamail.biz", "guerrillamail.com",
        "guerrillamail.de", "guerrillamail.info", "guerrillamail.net", "guerrillamail.org",
        "guerrillamailblock.com", "inboxkitten.com", "maildrop.cc", "mailinator.com",
        "mailnesia.com", "mailsac.com", "mintemail.com", "moakt.com", "mohmal.com",
        "mytemp.email", "sharklasers.com", "spam4.me", "spamgourmet.com", "temp-mail.io",
        "temp-mail.org", "tempmail.com", "tempmailo.com", "throwawaymail.com", "trashmail.com",
        "yopmail.com", "yopmail.fr", "yopmail.net",
    };

    public static Dictionary<string, string> ValidateRegistration(RegisterRequest request)
    {
        var errors = new Dictionary<string, string>();

        var nameError = ValidateFullName(request.FullName);
        if (nameError is not null) errors["fullName"] = nameError;

        var emailError = ValidateEmail(request.Email);
        if (emailError is not null) errors["email"] = emailError;

        var passwordError = ValidatePassword(request.Password);
        if (passwordError is not null) errors["password"] = passwordError;

        // Optional: a Google sign-in creates an account with no phone. A number that is given has
        // to be a real one, though, in the same E.164 shape the rest of the app stores.
        if (!string.IsNullOrWhiteSpace(request.Phone) &&
            !PhoneNumbers.TryNormalize(request.Phone, out _, out var phoneProblem))
        {
            errors["phone"] = phoneProblem ?? "Enter a valid phone number.";
        }

        var type = request.AccountType?.Trim().ToUpperInvariant();
        if (type is not ("INDIVIDUAL" or "BOOKSTORE"))
            errors["accountType"] = "Choose Individual or Bookstore.";

        if (type == "BOOKSTORE" && string.IsNullOrWhiteSpace(request.StoreName))
            errors["storeName"] = "Enter your store name.";

        if (!request.AcceptedTerms)
            errors["acceptedTerms"] = "Accept the Terms of Service to create an account.";

        return errors;
    }

    /// <summary>
    /// What is wrong with the address, or null when it could receive mail. A real syntactic check,
    /// not "does it contain an @": one @, a local part of address characters, a domain of at least
    /// two labels with a real ending, no whitespace, and a sensible length.
    /// </summary>
    public static string? ValidateEmail(string? raw)
    {
        var email = raw?.Trim();
        if (string.IsNullOrEmpty(email)) return "Enter your email address.";
        if (email.Length > 254) return "That email address is too long.";
        if (email.Any(char.IsWhiteSpace)) return "An email address cannot contain spaces.";

        var at = email.IndexOf('@');
        if (at <= 0 || at != email.LastIndexOf('@') || at == email.Length - 1)
            return "An email address has one @ in it, like you@example.com.";

        var local = email[..at];
        var domain = email[(at + 1)..];

        if (local.Length > 64) return "The part before the @ is too long.";
        if (!EmailLocal().IsMatch(local)) return "Check the part before the @ for a stray character.";

        if (domain.Length > 253) return "That email address is too long.";

        var labels = domain.Split('.');
        if (labels.Length < 2) return "The address needs a domain, like example.com.";
        if (labels.Any(label => label.Length is 0 or > 63 || !DomainLabel().IsMatch(label)))
            return "Check the part after the @; it does not look like a domain.";

        if (!TopLevelDomain().IsMatch(labels[^1]))
            return "Check the end of the address, like .com or .eg.";

        if (IsDisposableEmail(email))
            return "Use an address you keep. That one cannot receive our confirmation link.";

        return null;
    }

    /// <summary>True when the address sits on a throwaway service, subdomains included.</summary>
    public static bool IsDisposableEmail(string email)
    {
        var at = email.LastIndexOf('@');
        if (at < 0 || at == email.Length - 1) return false;

        var labels = email[(at + 1)..].TrimEnd('.').Split('.');
        for (var i = 0; i < labels.Length; i++)
        {
            if (DisposableDomains.Contains(string.Join('.', labels[i..]))) return true;
        }

        return false;
    }

    /// <summary>What is wrong with the name, or null when it looks like a person's name.</summary>
    public static string? ValidateFullName(string? raw)
    {
        var name = raw?.Trim();
        if (string.IsNullOrEmpty(name)) return "Enter your full name.";
        if (name.Length > 100) return "Full name must be 100 characters or fewer.";
        if (!NamePattern().IsMatch(name)) return "Use letters and spaces; leave out numbers and symbols.";
        if (name.Count(char.IsLetter) < 2) return "Enter your full name.";
        return null;
    }

    public static string? ValidatePassword(string? password)
    {
        if (string.IsNullOrWhiteSpace(password)) return "Choose a password.";
        if (password.Length < 8) return "Use at least 8 characters.";
        if (password.Length > 128) return "Use 128 characters or fewer.";
        if (!password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            return "Include at least one letter and one digit.";
        return null;
    }
}
