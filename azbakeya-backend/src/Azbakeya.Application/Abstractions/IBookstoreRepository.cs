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
    int ActiveListings, IReadOnlyList<PublicBranch> Branches,
    // The plan the shop is on, shown on its page the same way a promoted book says it is promoted.
    string? PlanName = null, DateTimeOffset? PlanEndsAt = null);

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

    /// <summary>The plan a store is on right now, with the day it ends, or null when it has none.</summary>
    Task<StorePlan?> GetActivePlanAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// Puts a store on a plan from today for a number of days, replacing whatever it was on.
    /// This is the seam a payment provider plugs into: a checkout that succeeds writes this row.
    /// </summary>
    Task<StorePlan?> GrantPlanAsync(Guid userId, string planCode, int days, CancellationToken ct);

    /// <summary>Ends the store's plan now. Nothing is deleted, so the store keeps its books.</summary>
    Task<bool> RevokePlanAsync(Guid userId, CancellationToken ct);

    /// <summary>Every store with the plan it is on, for the console.</summary>
    Task<IReadOnlyList<StorePlanRow>> ListStorePlansAsync(CancellationToken ct);
}

/// <summary>A store's live plan: which one, when it started and when it ends.</summary>
public sealed record StorePlan(short PlanId, string PlanCode, string PlanName, decimal PriceEgp, int? ListingCap,
    DateTimeOffset StartsAt, DateTimeOffset EndsAt);

/// <summary>One row of the console's list: the store, its plan and when it ends, if it has one.</summary>
public sealed record StorePlanRow(Guid StoreUserId, string StoreName, string? PlanCode, string? PlanName,
    DateTimeOffset? EndsAt);
