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

        stores.MapGet("/{userId:guid}", async (Guid userId, IBookstoreRepository repo, CancellationToken ct) =>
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

            return Results.Ok(new PublicBookstore(profile.UserId, profile.StoreName, profile.Bio,
                profile.VerifiedAt is not null, profile.VerifiedAt, active, publicBranches,
                plan?.PlanName, plan?.EndsAt, profile.Slug));
        }).WithName("GetBookstore");

        // The short address a shop prints on its wall: /s/{slug}. It resolves to the same public
        // profile as the id route, so the storefront is one page with two ways in, and the short one
        // is the one that gets printed.
        stores.MapGet("/by-slug/{slug}", async (string slug, IBookstoreRepository repo, CancellationToken ct) =>
        {
            var profile = await repo.GetProfileBySlugAsync(slug, ct);
            if (profile is null) return Results.NotFound();

            var branches = await repo.GetBranchesAsync(profile.UserId, ct);
            var active = await repo.CountActiveListingsAsync(profile.UserId, ct);
            var publicBranches = branches
                .Select(b => new PublicBranch(b.Id, b.StoreUserId, b.Label, b.StreetAddress, b.DistrictId,
                    b.Lat, b.Lng, b.WorkingHours, b.Directions))
                .ToList();
            var plan = await repo.GetActivePlanAsync(profile.UserId, ct);

            return Results.Ok(new PublicBookstore(profile.UserId, profile.StoreName, profile.Bio,
                profile.VerifiedAt is not null, profile.VerifiedAt, active, publicBranches,
                plan?.PlanName, plan?.EndsAt, profile.Slug));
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

        return app;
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
