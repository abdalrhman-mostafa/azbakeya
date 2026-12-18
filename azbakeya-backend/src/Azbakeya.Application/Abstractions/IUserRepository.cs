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
    string? StoreName);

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
    Task UpdateProfileAsync(Guid userId, string fullName, string? whatsapp, string? facebook, short? districtId, CancellationToken ct);
    Task CreateBookstoreProfileAsync(Guid userId, string storeName, CancellationToken ct);

    /// <summary>The seller card a public page renders: name, store, contact, location.</summary>
    Task<PublicUserProfile?> FindPublicProfileAsync(Guid id, CancellationToken ct);

    Task<bool> SetEmailVerifiedAsync(Guid userId, DateTimeOffset verifiedAt, CancellationToken ct);
    Task<bool> SetPasswordHashAsync(Guid userId, string passwordHash, CancellationToken ct);

    /// <summary>
    /// Signs in with Google, or links, or creates, under one rule: an existing account is only
    /// joined when Google has confirmed the address, so a Google account made with someone else's
    /// email cannot take over an account that already exists.
    /// </summary>
    Task<GoogleLinkResult> LinkOrCreateGoogleUserAsync(GoogleUserInfo identity, DateTimeOffset now, CancellationToken ct);
}
