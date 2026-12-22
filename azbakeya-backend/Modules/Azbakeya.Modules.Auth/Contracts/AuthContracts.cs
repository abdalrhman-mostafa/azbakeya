using Azbakeya.Domain.Users;

namespace Azbakeya.Modules.Auth.Contracts;

public sealed record RegisterRequest(
    string? FullName,
    string? Email,
    string? Password,
    string? Phone,
    string? AccountType,
    short? DistrictId,
    string? StoreName,
    bool AcceptedTerms,
    /// <summary>The language of the page the account was created on: "ar" or "en".</summary>
    string? Language = null);

public sealed record LoginRequest(string? Email, string? Password);

public sealed record UpdateProfileRequest(
    string? FullName,
    string? WhatsappNumber,
    string? FacebookUrl,
    short? DistrictId);

public sealed record UserResponse(
    Guid Id,
    string FullName,
    string? Email,
    string? Phone,
    string AccountType,
    string AccountStatus,
    short? DistrictId,
    string? WhatsappNumber,
    string? FacebookUrl,
    bool EmailVerified,
    DateTimeOffset CreatedAt,
    bool NeedsOnboarding,
    /// <summary>False for a Google-only account, which has no password to confirm with.</summary>
    bool HasPassword,
    /// <summary>"en" or "ar": the language this account reads in, which its email follows.</summary>
    string PreferredLanguage)
{
    public static UserResponse From(User user) => new(
        user.Id,
        user.FullName,
        user.Email,
        user.Phone,
        user.AccountType.ToString(),
        user.AccountStatus.ToString(),
        user.DistrictId,
        user.WhatsappNumber,
        user.FacebookUrl,
        user.EmailVerifiedAt is not null,
        user.CreatedAt,
        user.NeedsOnboarding,
        user.PasswordHash is not null,
        user.PreferredLanguage);
}

public sealed record AuthOutcome(bool Succeeded, int StatusCode, string? Error, User? User, string? SessionToken)
{
    public static AuthOutcome Fail(int status, string error) => new(false, status, error, null, null);
    public static AuthOutcome Success(User user, string token) => new(true, 200, null, user, token);
}

/// <summary>The language a signed-in reader wants their account and their email in.</summary>
public sealed record LanguageRequest(string? Language);
