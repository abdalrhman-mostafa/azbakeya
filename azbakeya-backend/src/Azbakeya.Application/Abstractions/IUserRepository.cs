using Azbakeya.Domain.Users;

namespace Azbakeya.Application.Abstractions;

/// <summary>What a buyer may see about a seller: never the email, never the account phone.</summary>
public sealed record PublicUserProfile(
    Guid Id,
    string DisplayName,
    string AccountType,
    bool Verified,
    string? Bio,
    string? WhatsappNumber,
    string? FacebookUrl,
    short? DistrictId,
    DateTimeOffset CreatedAt,
    string? StoreName,
    string? InstagramHandle,
    // The seller's own places online. Public on purpose: a shop's site and its TikTok are how the
    // shop advertises itself, the same way its address and its opening hours are.
    string? WebsiteUrl = null,
    string? TikTokUrl = null);

/// <summary>What happened when a Google identity met the user table.</summary>
public enum GoogleLinkStatus
{
    /// <summary>An account already existed for this Google identity, or for a Google-verified email.</summary>
    Linked,
    /// <summary>No account existed, so one was created.</summary>
    Created,
    /// <summary>Google did not confirm the address, so nothing was linked and nothing was created.</summary>
    EmailUnverified
}

public sealed record GoogleLinkResult(GoogleLinkStatus Status, Guid? UserId);

public interface IUserRepository
{
    Task<User?> FindByEmailAsync(string email, CancellationToken ct);
    Task<User?> FindByIdAsync(Guid id, CancellationToken ct);
    Task<bool> EmailExistsAsync(string email, CancellationToken ct);
    Task<bool> PhoneExistsAsync(string phone, CancellationToken ct);
    Task<Guid> CreateAsync(NewUser user, CancellationToken ct);
    Task UpdateProfileAsync(Guid userId, string fullName, string? whatsapp, string? facebook, string? instagram,
        string? website, string? tiktok, short? districtId, CancellationToken ct);
    Task CreateBookstoreProfileAsync(Guid userId, string storeName, CancellationToken ct);

    /// <summary>The seller card a public page renders: name, store, contact, location.</summary>
    Task<PublicUserProfile?> FindPublicProfileAsync(Guid id, CancellationToken ct);

    Task<bool> SetEmailVerifiedAsync(Guid userId, DateTimeOffset verifiedAt, CancellationToken ct);

    /// <summary>Stores the language an account reads in. False when there is no such account.</summary>
    Task<bool> SetPreferredLanguageAsync(Guid userId, string language, CancellationToken ct);

    /// <summary>
    /// Finishes the registration details a Google sign-in never asks for: the phone a buyer reaches,
    /// and the district the seller sells from. Stamps the row so the step is asked once.
    /// </summary>
    Task CompleteOnboardingAsync(Guid userId, string? phone, short? districtId, DateTimeOffset now, CancellationToken ct);

    /// <summary>Records "later": the step was shown, and is not shown again on every sign-in.</summary>
    Task SkipOnboardingAsync(Guid userId, DateTimeOffset now, CancellationToken ct);

    /// <summary>
    /// Changes how an account sells, and only while it has published nothing: a listing carries a
    /// denormalised copy of the seller type, so switching afterwards would rewrite rows a person
    /// already published. Returns false when the account has listings and was left alone.
    /// </summary>
    Task<bool> SetSellingAccountTypeAsync(Guid userId, AccountType accountType, CancellationToken ct);
    Task<bool> SetPasswordHashAsync(Guid userId, string passwordHash, CancellationToken ct);

    /// <summary>
    /// Signs in with Google, or links, or creates, under one rule: an existing account is only
    /// joined when Google has confirmed the address, so a Google account made with someone else's
    /// email cannot take over an account that already exists.
    /// </summary>
    Task<GoogleLinkResult> LinkOrCreateGoogleUserAsync(GoogleUserInfo identity, DateTimeOffset now, CancellationToken ct);

    /// <summary>
    /// Closes the account from the account holder's own request: stamped, banned so an open session
    /// stops working on its next request, contact details cleared, what they published taken off the
    /// shop, and every session revoked. The rows stay for the record, as a moderator's deletion does.
    /// </summary>
    Task<bool> CloseAccountAsync(Guid userId, DateTimeOffset now, CancellationToken ct);

    /// <summary>
    /// Everything this account has on the site, as plain JSON-ready data: the profile, the listings,
    /// favourites, the messages they sent, the exchange proposals, notifications, blocks and a store
    /// with its branches. Null when the account does not exist.
    /// </summary>
    Task<Dictionary<string, object>?> ExportAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// Every active administrator, for the alerts only an administrator can act on. Deleted and
    /// banned accounts are not in it: they cannot open the console, so a notice to them is noise.
    /// </summary>
    Task<IReadOnlyList<User>> ListActiveAdminsAsync(CancellationToken ct);
}
