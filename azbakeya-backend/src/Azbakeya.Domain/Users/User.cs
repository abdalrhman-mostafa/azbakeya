namespace Azbakeya.Domain.Users;

public sealed record User
{
    public required Guid Id { get; init; }
    public required string FullName { get; init; }
    public string? Email { get; init; }
    public string? Phone { get; init; }
    public string? PasswordHash { get; init; }
    public required AccountType AccountType { get; init; }
    public required AccountStatus AccountStatus { get; init; }
    public short? DistrictId { get; init; }
    public string? AvatarUrl { get; init; }
    public string? WhatsappNumber { get; init; }
    public string? FacebookUrl { get; init; }
    public string? InstagramHandle { get; init; }
    /// <summary>The seller's own site, canonical "https://host/path". Optional, like the other links.</summary>
    public string? WebsiteUrl { get; init; }
    /// <summary>The seller's TikTok profile, canonical "https://www.tiktok.com/@handle". Optional.</summary>
    public string? TikTokUrl { get; init; }
    public DateTimeOffset? EmailVerifiedAt { get; init; }
    public DateTimeOffset CreatedAt { get; init; }

    /// <summary>
    /// The language this account reads in, "en" or "ar". Email reads it, so a message never
    /// changes language because of the page that happened to trigger it.
    /// </summary>
    public string PreferredLanguage { get; init; } = "en";

    /// <summary>When the person finished, or skipped, the details a Google sign-in never asks for.</summary>
    public DateTimeOffset? OnboardingCompletedAt { get; init; }

    public bool CanSignIn => AccountStatus is AccountStatus.ACTIVE or AccountStatus.PENDING_VERIFICATION;

    /// <summary>
    /// True while the account still owes the details only the email form asks for: a phone a buyer
    /// can reach, and - for an individual - a district to sell from. A shop is the exception: it can
    /// be online only, so finishing without a district finishes it, and it gives an address later
    /// from its own dashboard. Asked once: finishing the step or answering "later" stamps the row,
    /// so nobody is nagged on every sign-in.
    /// </summary>
    public bool NeedsOnboarding =>
        OnboardingCompletedAt is null
        && (Phone is null
            || (AccountType != Azbakeya.Domain.Users.AccountType.BOOKSTORE && DistrictId is null));
}
