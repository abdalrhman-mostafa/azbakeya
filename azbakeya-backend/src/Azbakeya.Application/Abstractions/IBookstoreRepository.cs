namespace Azbakeya.Application.Abstractions;

public sealed record BookstoreProfile(
    Guid UserId, string StoreName, string? Bio, int? ListingCap, DateTimeOffset? VerifiedAt, DateTimeOffset CreatedAt);

public sealed record BookstoreBranch(
    Guid Id, Guid StoreUserId, string? Label, string StreetAddress, short? DistrictId,
    decimal? Lat, decimal? Lng, string? Phone, string? WorkingHours);

/// <summary>A branch as the public profile shows it: where it is and when it is open, no phone.</summary>
public sealed record PublicBranch(
    Guid Id, Guid StoreUserId, string? Label, string StreetAddress, short? DistrictId,
    decimal? Lat, decimal? Lng, string? WorkingHours);

public sealed record PublicBookstore(
    Guid UserId, string StoreName, string? Bio, bool Verified, DateTimeOffset? VerifiedAt,
    int ActiveListings, IReadOnlyList<PublicBranch> Branches);

public interface IBookstoreRepository
{
    Task<BookstoreProfile?> GetProfileAsync(Guid userId, CancellationToken ct);
    Task<BookstoreProfile> UpsertProfileAsync(Guid userId, string storeName, string? bio, CancellationToken ct);
    Task<IReadOnlyList<BookstoreBranch>> GetBranchesAsync(Guid userId, CancellationToken ct);
    Task<BookstoreBranch> AddBranchAsync(Guid userId, string? label, string streetAddress, short? districtId,
        decimal? lat, decimal? lng, string? phone, string? workingHoursJson, CancellationToken ct);
    Task<bool> UpdateBranchAsync(Guid userId, Guid branchId, string? label, string? streetAddress, short? districtId,
        string? phone, string? workingHoursJson, CancellationToken ct);
    Task<bool> DeleteBranchAsync(Guid userId, Guid branchId, CancellationToken ct);
    Task<int> CountActiveListingsAsync(Guid userId, CancellationToken ct);
    /// <summary>Profile cap first, then the active subscription plan's cap. Null means unlimited.</summary>
    Task<int?> GetListingCapAsync(Guid userId, CancellationToken ct);
}
