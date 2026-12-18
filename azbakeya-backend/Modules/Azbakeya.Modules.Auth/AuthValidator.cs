using System.Text.RegularExpressions;
using Azbakeya.Modules.Auth.Contracts;

namespace Azbakeya.Modules.Auth;

public static partial class AuthValidator
{
    [GeneratedRegex(@"^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$", RegexOptions.IgnoreCase)]
    private static partial Regex EmailPattern();

    [GeneratedRegex(@"^\+?[0-9]{8,15}$")]
    private static partial Regex PhonePattern();

    public static Dictionary<string, string> ValidateRegistration(RegisterRequest request)
    {
        var errors = new Dictionary<string, string>();

        if (string.IsNullOrWhiteSpace(request.FullName) || request.FullName.Trim().Length < 2)
            errors["fullName"] = "Enter your full name.";
        else if (request.FullName.Trim().Length > 100)
            errors["fullName"] = "Full name must be 100 characters or fewer.";

        if (string.IsNullOrWhiteSpace(request.Email) || !EmailPattern().IsMatch(request.Email.Trim()))
            errors["email"] = "Enter a valid email address.";

        var passwordError = ValidatePassword(request.Password);
        if (passwordError is not null) errors["password"] = passwordError;

        if (!string.IsNullOrWhiteSpace(request.Phone) && !PhonePattern().IsMatch(request.Phone.Trim()))
            errors["phone"] = "Enter a phone number with 8 to 15 digits, optionally starting with +.";

        var type = request.AccountType?.Trim().ToUpperInvariant();
        if (type is not ("INDIVIDUAL" or "BOOKSTORE"))
            errors["accountType"] = "Choose Individual or Bookstore.";

        if (type == "BOOKSTORE" && string.IsNullOrWhiteSpace(request.StoreName))
            errors["storeName"] = "Enter your store name.";

        if (!request.AcceptedTerms)
            errors["acceptedTerms"] = "Accept the Terms of Service to create an account.";

        return errors;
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
