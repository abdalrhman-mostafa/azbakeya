using System.Security.Claims;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Users;

public sealed record SaveStoreProfileRequest(string? StoreName, string? Bio);

public sealed record BranchRequest(
    string? Label, string? StreetAddress, short? DistrictId, decimal? Lat, decimal? Lng,
    string? Phone, JsonElement? WorkingHours,
    // How to reach this branch, in the shop's own words. Null on an update keeps what is stored.
    string? Directions = null);

public static class BookstoreEndpoints
{
    public static IEndpointRouteBuilder MapBookstoreEndpoints(this IEndpointRouteBuilder app)
    {
        var stores = app.MapGroup("/api/bookstores").WithTags("Bookstores");

        stores.MapGet("/{userId:guid}", async (Guid userId, HttpContext http, IBookstoreRepository repo,
            CancellationToken ct) =>
        {
            var profile = await repo.GetProfileAsync(userId, ct);
            if (profile is null) return Results.NotFound();

            var branches = await repo.GetBranchesAsync(userId, ct);
            var active = await repo.CountActiveListingsAsync(userId, ct);

            // A phone number is contact, and contact needs an account (see ContactEndpoints): the
            // public profile carries the branch's place and hours, never its number.
            var publicBranches = branches
                .Select(b => new PublicBranch(b.Id, b.StoreUserId, b.Label, b.StreetAddress, b.DistrictId,
                    b.Lat, b.Lng, b.WorkingHours, b.Directions))
                .ToList();

            var plan = await repo.GetActivePlanAsync(userId, ct);

            // The follower count is public, the way the stock count is. Whether *this* reader
            // follows it is only answered for a reader who is signed in; anyone else is told no,
            // which is also the truth.
            var followers = await repo.CountFollowersAsync(userId, ct);
            var following = UserId(http) is { } reader && await repo.IsFollowingAsync(userId, reader, ct);

            return Results.Ok(new PublicBookstore(profile.UserId, profile.StoreName, profile.Bio,
                profile.VerifiedAt is not null, profile.VerifiedAt, active, publicBranches,
                plan?.PlanName, plan?.EndsAt, profile.Slug, followers, following));
        }).WithName("GetBookstore");

        // The short address a shop prints on its wall: /s/{slug}. It resolves to the same public
        // profile as the id route, so the storefront is one page with two ways in, and the short one
        // is the one that gets printed.
        stores.MapGet("/by-slug/{slug}", async (string slug, HttpContext http, IBookstoreRepository repo,
            CancellationToken ct) =>
        {
            var profile = await repo.GetProfileBySlugAsync(slug, ct);

            // The address is the shop's own name, so it can be Arabic: azbakeya.com/s/مكتبة-المدى.
            // A client that percent-encodes it - the site does, and so does any browser address bar -
            // arrives with the escapes still on the route value, so the address is looked up as it
            // was sent and then once more decoded. Without this, every shop named in Arabic had a
            // short address that answered 404 to the site's own request.
            if (profile is null)
            {
                var decoded = DecodeSlug(slug);
                if (decoded != slug) profile = await repo.GetProfileBySlugAsync(decoded, ct);
            }

            if (profile is null) return Results.NotFound();

            var branches = await repo.GetBranchesAsync(profile.UserId, ct);
            var active = await repo.CountActiveListingsAsync(profile.UserId, ct);
            var publicBranches = branches
                .Select(b => new PublicBranch(b.Id, b.StoreUserId, b.Label, b.StreetAddress, b.DistrictId,
                    b.Lat, b.Lng, b.WorkingHours, b.Directions))
                .ToList();
            var plan = await repo.GetActivePlanAsync(profile.UserId, ct);

            var followers = await repo.CountFollowersAsync(profile.UserId, ct);
            var following = UserId(http) is { } reader &&
                            await repo.IsFollowingAsync(profile.UserId, reader, ct);

            return Results.Ok(new PublicBookstore(profile.UserId, profile.StoreName, profile.Bio,
                profile.VerifiedAt is not null, profile.VerifiedAt, active, publicBranches,
                plan?.PlanName, plan?.EndsAt, profile.Slug, followers, following));
        }).WithName("GetBookstoreBySlug");

        stores.MapGet("/me", async (HttpContext http, IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var profile = await repo.GetProfileAsync(userId, ct);
            var branches = await repo.GetBranchesAsync(userId, ct);
            var active = await repo.CountActiveListingsAsync(userId, ct);

            var plan = await repo.GetActivePlanAsync(userId, ct);

            return Results.Ok(new { profile, branches, activeListings = active, plan });
        }).RequireAuthorization().WithName("GetMyBookstore");

        stores.MapPut("/me", async (SaveStoreProfileRequest request, HttpContext http,
            IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (AccountType(http) != "BOOKSTORE")
                return Results.Problem("Only bookstore accounts have a store profile.", statusCode: 403);

            if (string.IsNullOrWhiteSpace(request.StoreName) || request.StoreName.Trim().Length < 2)
                return Results.ValidationProblem(Problem("storeName", "Enter the store name."));
            if (request.StoreName.Trim().Length > 120)
                return Results.ValidationProblem(Problem("storeName", "Keep the store name under 120 characters."));
            if (request.Bio is { Length: > 2000 })
                return Results.ValidationProblem(Problem("bio", "Keep the description under 2000 characters."));

            var profile = await repo.UpsertProfileAsync(userId, request.StoreName.Trim(), request.Bio?.Trim(), ct);
            return Results.Ok(new { profile });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("SaveMyBookstore");

        // The shop's own short address: what it is, whether it may still change, and what a typed
        // address would come out as. The picker asks these before it offers a save button.
        stores.MapGet("/me/slug", async (HttpContext http, IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var profile = await repo.GetProfileAsync(userId, ct);
            if (profile is null) return Results.NotFound();
            var changed = await repo.HasChangedSlugAsync(userId, ct);
            return Results.Ok(new
            {
                slug = profile.Slug,
                url = profile.Slug is null ? null : $"/s/{profile.Slug}",
                // A shop with no address has nothing to change, so the once-only rule cannot
                // apply to it: the first address is always allowed, and only a shop that already
                // has one is held to one change.
                canChange = profile.Slug is null || !changed,
            });
        }).RequireAuthorization().WithName("MyStoreSlug");

        stores.MapGet("/slug-available", async (string? slug, IBookstoreRepository repo, CancellationToken ct) =>
        {
            var wanted = repo.NormaliseSlug(slug ?? "");
            var free = await repo.IsSlugFreeAsync(wanted, ct);
            return Results.Ok(new
            {
                slug = wanted,
                available = free,
                suggestion = free ? null : await repo.SuggestSlugAsync(wanted, ct),
            });
        }).WithName("SlugAvailable");

        stores.MapPut("/me/slug", async (ChangeSlugRequest request, HttpContext http,
            IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var wanted = repo.NormaliseSlug(request.Slug ?? "");
            if (wanted.Length < 3)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["slug"] = ["An address needs at least three letters or digits."],
                });

            var outcome = await repo.ChangeSlugAsync(userId, wanted, ct);
            return outcome switch
            {
                SlugChange.Changed => Results.Ok(new { slug = wanted, url = $"/s/{wanted}" }),
                SlugChange.Unchanged => Results.Ok(new { slug = wanted, url = $"/s/{wanted}" }),
                SlugChange.Taken => Results.Problem(
                    $"That address is taken. Try {await repo.SuggestSlugAsync(wanted, ct)}.",
                    statusCode: 409),
                SlugChange.AlreadyChanged => Results.Problem(
                    "The address can only be changed once.", statusCode: 409),
                _ => Results.NotFound(),
            };
        }).RequireAuthorization().WithName("ChangeMyStoreSlug");

        stores.MapGet("/me/branches", async (HttpContext http, IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            return Results.Ok(new { items = await repo.GetBranchesAsync(userId, ct) });
        }).RequireAuthorization().WithName("ListMyBranches");

        stores.MapPost("/me/branches", async (BranchRequest request, HttpContext http,
            IBookstoreRepository repo, ILocationRepository locations, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (AccountType(http) != "BOOKSTORE")
                return Results.Problem("Only bookstore accounts have branches.", statusCode: 403);
            if (string.IsNullOrWhiteSpace(request.StreetAddress))
                return Results.ValidationProblem(Problem("streetAddress", "Enter the street address."));
            if (request.DistrictId is { } districtId && !await locations.DistrictExistsAsync(districtId, ct))
                return Results.ValidationProblem(Problem("districtId", "Unknown district."));
            if (request.Directions is { Length: > 1200 })
                return Results.ValidationProblem(Problem("directions", "Keep the directions under 1200 characters."));

            var branch = await repo.AddBranchAsync(userId, request.Label, request.StreetAddress.Trim(),
                request.DistrictId, request.Lat, request.Lng, request.Phone,
                request.WorkingHours?.GetRawText(), NormalizeDirections(request.Directions), ct);

            return Results.Created($"/api/bookstores/me/branches/{branch.Id}", branch);
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("AddBranch");

        stores.MapPatch("/me/branches/{id:guid}", async (Guid id, BranchRequest request, HttpContext http,
            IBookstoreRepository repo, ILocationRepository locations, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (request.DistrictId is { } districtId && !await locations.DistrictExistsAsync(districtId, ct))
                return Results.ValidationProblem(Problem("districtId", "Unknown district."));
            if (request.Directions is { Length: > 1200 })
                return Results.ValidationProblem(Problem("directions", "Keep the directions under 1200 characters."));

            var updated = await repo.UpdateBranchAsync(userId, id, request.Label, request.StreetAddress,
                request.DistrictId, request.Phone, request.WorkingHours?.GetRawText(),
                NormalizeDirections(request.Directions), ct);
            return updated ? Results.NoContent() : Results.NotFound();
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("UpdateBranch");

        stores.MapDelete("/me/branches/{id:guid}", async (Guid id, HttpContext http,
            IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            return await repo.DeleteBranchAsync(userId, id, ct) ? Results.NoContent() : Results.NotFound();
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("DeleteBranch");

        MapFollow(stores);

        return app;
    }

    /// <summary>
    /// Following a shop: the button on the shop's page, and the number under it.
    ///
    /// Both calls answer with the same two facts, so the page redraws from the answer instead of
    /// guessing what its own click did: whether this reader follows the shop now, and how many do.
    /// Both are idempotent - following twice is one follower, unfollowing what was never followed
    /// leaves the same count - because a second click, a double tap and a retried request all arrive
    /// here, and none of them is a mistake worth an error message.
    ///
    /// Signing in is the only requirement. A reader whose address is not confirmed yet can still
    /// follow a shop: nothing is put in another person's inbox and nothing enters the marketplace,
    /// which is what the verified-email policy guards elsewhere.
    /// </summary>
    private static void MapFollow(IEndpointRouteBuilder app)
    {
        app.MapPut("/{userId:guid}/follow", async (Guid userId, HttpContext http,
            IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } readerId) return Results.Unauthorized();
            if (readerId == userId)
                return Results.Problem("You cannot follow your own shop.", statusCode: 400);
            if (await repo.GetProfileAsync(userId, ct) is null) return Results.NotFound();

            var state = await repo.FollowAsync(userId, readerId, ct);
            return Results.Ok(new { following = state.Following, followerCount = state.Followers });
        }).RequireAuthorization().RequireRateLimiting("member-write").WithName("FollowBookstore");

        app.MapDelete("/{userId:guid}/follow", async (Guid userId, HttpContext http,
            IBookstoreRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } readerId) return Results.Unauthorized();

            // No "does this shop exist" check: the only rows this can delete are the reader's own,
            // and a shop that is gone has no rows left to delete. The answer is the same either way.
            var state = await repo.UnfollowAsync(userId, readerId, ct);
            return Results.Ok(new { following = state.Following, followerCount = state.Followers });
        }).RequireAuthorization().RequireRateLimiting("member-write").WithName("UnfollowBookstore");
    }

    /// <summary>
    /// An address with its percent-escapes taken off, or the address exactly as it came when the
    /// escapes are malformed. A bad address is a 404 either way; it is not an exception.
    /// </summary>
    private static string DecodeSlug(string slug)
    {
        try
        {
            return Uri.UnescapeDataString(slug);
        }
        catch (UriFormatException)
        {
            return slug;
        }
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static string? AccountType(HttpContext http) => http.User.FindFirstValue("account_type");

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    /// <summary>
    /// A note written by hand, so it is stored as it was written with only the surrounding blank
    /// space taken off. Empty is not a note: it becomes null, which is what the page reads as
    /// "the shop has not written one yet".
    /// </summary>
    private static string? NormalizeDirections(string? raw) =>
        string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();
}

public sealed record ChangeSlugRequest(string? Slug);
