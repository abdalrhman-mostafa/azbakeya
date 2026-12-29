namespace Azbakeya.Application.Abstractions;

public sealed record BookstoreProfile(
    Guid UserId, string StoreName, string? Bio, int? ListingCap, DateTimeOffset? VerifiedAt, DateTimeOffset CreatedAt,
    // The store's own short address, /s/{slug}. Assigned once and never changed, so a printed code
    // keeps working after a rename.
    string? Slug = null);

public sealed record BookstoreBranch(
    Guid Id, Guid StoreUserId, string? Label, string StreetAddress, short? DistrictId,
    decimal? Lat, decimal? Lng, string? Phone, string? WorkingHours,
    // How to reach the branch, in the shop's own words: which corner to turn at, what stands
    // opposite the door. Null when the shop has not written one, which is not the same as a
    // branch that has nothing to say.
    string? Directions = null);

/// <summary>A branch as the public profile shows it: where it is and when it is open, no phone.</summary>
public sealed record PublicBranch(
    Guid Id, Guid StoreUserId, string? Label, string StreetAddress, short? DistrictId,
    decimal? Lat, decimal? Lng, string? WorkingHours, string? Directions = null);

public sealed record PublicBookstore(
    Guid UserId, string StoreName, string? Bio, bool Verified, DateTimeOffset? VerifiedAt,
    int ActiveListings, IReadOnlyList<PublicBranch> Branches,
    // The plan the shop is on, shown on its page the same way a promoted book says it is promoted.
    string? PlanName = null, DateTimeOffset? PlanEndsAt = null, string? Slug = null,
    // How many readers follow this shop, and whether the reader asking is one of them. The count is
    // public; the flag is only ever true for a signed-in reader who follows it.
    int FollowerCount = 0, bool Following = false);

/// <summary>
/// Where a shop's follows stand after a change: whether this reader follows it now, and how many
/// readers do. Both numbers come from the rows themselves, in the same read, so the button and the
/// count on the page can never disagree.
/// </summary>
public sealed record FollowState(bool Following, int Followers);

public interface IBookstoreRepository
{
    Task<BookstoreProfile?> GetProfileAsync(Guid userId, CancellationToken ct);

    /// <summary>The store that owns a short address, or null when nobody does.</summary>
    Task<BookstoreProfile?> GetProfileBySlugAsync(string slug, CancellationToken ct);
    Task<BookstoreProfile> UpsertProfileAsync(Guid userId, string storeName, string? bio, CancellationToken ct);

    /// <summary>Whether a shop may take this address: free, and shaped like an address.</summary>
    Task<bool> IsSlugFreeAsync(string slug, CancellationToken ct);

    /// <summary>The first free address near this one, offered instead of a bare refusal.</summary>
    Task<string> SuggestSlugAsync(string slug, CancellationToken ct);

    /// <summary>
    /// The shop takes this address. Its own current address is not a change; a second change is
    /// refused, because the promise is one. The address it leaves keeps working.
    /// </summary>
    Task<SlugChange> ChangeSlugAsync(Guid userId, string slug, CancellationToken ct);

    /// <summary>Whether this shop has already used its one change of address.</summary>
    Task<bool> HasChangedSlugAsync(Guid userId, CancellationToken ct);

    /// <summary>A typed name turned into the address it would become, so the picker can show it.</summary>
    string NormaliseSlug(string slug);
    Task<IReadOnlyList<BookstoreBranch>> GetBranchesAsync(Guid userId, CancellationToken ct);
    Task<BookstoreBranch> AddBranchAsync(Guid userId, string? label, string streetAddress, short? districtId,
        decimal? lat, decimal? lng, string? phone, string? workingHoursJson, string? directions, CancellationToken ct);
    Task<bool> UpdateBranchAsync(Guid userId, Guid branchId, string? label, string? streetAddress, short? districtId,
        string? phone, string? workingHoursJson, string? directions, CancellationToken ct);
    Task<bool> DeleteBranchAsync(Guid userId, Guid branchId, CancellationToken ct);
    Task<int> CountActiveListingsAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// How many readers follow this shop. Public: it is on the shop's page for anyone to read, the
    /// same way the number of books in stock is.
    /// </summary>
    Task<int> CountFollowersAsync(Guid bookstoreId, CancellationToken ct);

    /// <summary>Whether this reader follows this shop. False for a reader who is not signed in.</summary>
    Task<bool> IsFollowingAsync(Guid bookstoreId, Guid followerId, CancellationToken ct);

    /// <summary>
    /// Follows the shop. Following a shop that is already followed is not an error and does not
    /// count twice: the answer is the state after the call, whichever way it got there.
    /// </summary>
    Task<FollowState> FollowAsync(Guid bookstoreId, Guid followerId, CancellationToken ct);

    /// <summary>
    /// Unfollows the shop. Unfollowing a shop that was not followed is not an error: the answer is
    /// the state after the call, and a second click lands in the same place as the first.
    /// </summary>
    Task<FollowState> UnfollowAsync(Guid bookstoreId, Guid followerId, CancellationToken ct);

    /// <summary>
    /// The readers who should hear that this shop listed something: everyone following it who has
    /// not turned the new-book switch off. A reader with no preferences row has never touched a
    /// switch, and the default is on, which is what following the shop meant.
    /// </summary>
    Task<IReadOnlyList<Guid>> ListNewBookFollowersAsync(Guid bookstoreId, CancellationToken ct);

    /// <summary>The plan a store is on right now, with the day it ends, or null when it has none.</summary>
    Task<StorePlan?> GetActivePlanAsync(Guid userId, CancellationToken ct);
    /// <summary>
    /// Puts a store on a plan from today for a number of days, replacing whatever it was on.
    /// This is the seam a payment provider plugs into: a checkout that succeeds writes this row.
    /// </summary>
    Task<StorePlan?> GrantPlanAsync(Guid userId, string planCode, int days, Guid adminId, string reason,
        CancellationToken ct);

    /// <summary>Ends the store's plan now. Nothing is deleted, so the store keeps its books.</summary>
    Task<bool> RevokePlanAsync(Guid userId, Guid adminId, string reason, CancellationToken ct);

    /// <summary>Every plan an administrator can put an account on, for the console's menu.</summary>
    Task<IReadOnlyList<PlanCatalogueRow>> ListPlanCatalogueAsync(CancellationToken ct);

    /// <summary>
    /// What one account may keep published, what it has published, and the plan it is on right now.
    /// Asked of any account: a person and a shop are the same question here.
    /// </summary>
    Task<PlanState> GetPlanStateAsync(Guid userId, CancellationToken ct);
}

/// <summary>A store's live plan: which one, when it started and when it ends.</summary>
public sealed record StorePlan(short PlanId, string PlanCode, string PlanName, decimal PriceEgp, int? ListingCap,
    DateTimeOffset StartsAt, DateTimeOffset EndsAt);

/// <summary>One plan an administrator can grant: what it is called, what it costs and what it allows.</summary>
public sealed record PlanCatalogueRow(string Code, string Name, decimal PriceEgp, int? ListingCap);

/// <summary>An account's ceiling and plan as the console shows them. A null cap means no ceiling.</summary>
public sealed record PlanState(int Published, int? Cap, string? PlanCode, string? PlanName,
    DateTimeOffset? EndsAt);

/// <summary>What came of a shop trying to take a short address.</summary>
public enum SlugChange
{
    Changed,
    Unchanged,
    Taken,
    AlreadyChanged,
    NoShop,
}
