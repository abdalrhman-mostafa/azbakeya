using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Users;

/// <summary>What a person still owes: a phone a buyer can reach, and a district they sell from.</summary>
public sealed record OnboardingState(bool Needed, string[] Missing);

public sealed record OnboardingRequest(
    string? Phone,
    short? DistrictId,
    string? AccountType,
    string? StoreName,
    bool AcceptedTerms);

/// <summary>
/// The rest of registration, for an account that did not come through the form.
///
/// A Google sign-in creates an account with Google's name and a confirmed address and nothing else:
/// no phone, no governorate, no district, no terms. Those are the fields that make the account
/// usable. Without a phone a seller cannot be reached from their own listing, because the contact
/// endpoint falls back from the listing's number to the account's; without a district the sell form
/// has no home to start from and the public seller card has no place on it.
///
/// So the callback sends a Google account here once, and the form below asks for exactly what the
/// email path asks for, with the same rules. "Later" is allowed and is remembered: the step is asked
/// once, never a gate in front of the site.
/// </summary>
public static class OnboardingEndpoints
{
    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    public static IEndpointRouteBuilder MapOnboardingEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/users/me/onboarding").WithTags("Users").RequireAuthorization();

        // What the step should ask for, from the account row rather than a cached claim.
        group.MapGet("", async (HttpContext http, IUserRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var user = await repo.FindByIdAsync(userId, ct);
            if (user is null) return Results.Unauthorized();

            // The phone is always owed. The district is owed by an individual and not by a shop,
            // which can be online only.
            var missing = new List<string>();
            if (user.Phone is null) missing.Add("phone");
            if (user.AccountType != AccountType.BOOKSTORE && user.DistrictId is null) missing.Add("district");

            return Results.Ok(new OnboardingState(user.NeedsOnboarding, missing.ToArray()));
        }).WithName("GetOnboarding");

        // Finishing it. The same rules the email form runs, decided here: a direct call gets exactly
        // these rejections, field by field.
        group.MapPost("", async (OnboardingRequest request, HttpContext http, IUserRepository repo,
            ILocationRepository locations, IClock clock, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var user = await repo.FindByIdAsync(userId, ct);
            if (user is null) return Results.Unauthorized();

            var errors = new Dictionary<string, string[]>();

            if (!PhoneNumbers.TryNormalize(request.Phone, out var phone, out var phoneProblem))
                errors["phone"] = new[] { phoneProblem ?? "Enter a valid phone number." };
            else if (phone is not null && await repo.PhoneExistsAsync(phone, ct))
                errors["phone"] = new[] { "This phone number is already registered." };

            if (!request.AcceptedTerms)
                errors["acceptedTerms"] = new[] { "Accept the Terms of Service to continue." };

            // How the account sells. An administrator sells as an individual and keeps its role; a
            // bookstore needs a name, exactly as at registration.
            var type = string.IsNullOrWhiteSpace(request.AccountType)
                ? AccountType.INDIVIDUAL
                : request.AccountType.Trim().ToUpperInvariant() switch
                {
                    "INDIVIDUAL" => AccountType.INDIVIDUAL,
                    "BOOKSTORE" => AccountType.BOOKSTORE,
                    _ => (AccountType?)null
                };

            if (type is null)
                errors["accountType"] = new[] { "Choose Individual or Bookstore." };
            else if (type == AccountType.BOOKSTORE && string.IsNullOrWhiteSpace(request.StoreName))
                errors["storeName"] = new[] { "Enter your store name." };

            // Where the seller is. An individual still says it, as the email form always asked. A
            // shop can be online only: it finishes without a district and gives its address later
            // from the dashboard. A district that was sent has to exist, whichever it is.
            if (type == AccountType.BOOKSTORE)
            {
                if (request.DistrictId is { } shopDistrict && !await locations.DistrictExistsAsync(shopDistrict, ct))
                    errors["district"] = new[] { "Unknown district." };
            }
            else if (type == AccountType.INDIVIDUAL)
            {
                if (request.DistrictId is not { } districtId)
                    errors["district"] = new[] { "Choose your district." };
                else if (!await locations.DistrictExistsAsync(districtId, ct))
                    errors["district"] = new[] { "Unknown district." };
            }

            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var now = clock.UtcNow;

            if (type == AccountType.BOOKSTORE && user.AccountType != AccountType.BOOKSTORE)
            {
                // Only an account that has published nothing may switch, so a published listing never
                // changes owner type underneath itself.
                if (await repo.SetSellingAccountTypeAsync(userId, AccountType.BOOKSTORE, ct))
                    await repo.CreateBookstoreProfileAsync(userId, request.StoreName!.Trim(), ct);
            }

            await repo.CompleteOnboardingAsync(userId, phone, request.DistrictId, now, ct);

            var updated = await repo.FindByIdAsync(userId, ct);
            if (updated is null) return Results.Unauthorized();

            return Results.Ok(new
            {
                user = new
                {
                    id = updated.Id,
                    fullName = updated.FullName,
                    email = updated.Email,
                    phone = updated.Phone,
                    districtId = updated.DistrictId,
                    accountType = updated.AccountType.ToString(),
                    needsOnboarding = updated.NeedsOnboarding
                }
            });
        }).WithName("CompleteOnboarding");

        // "Later". The step is asked once, not on every sign-in, and nothing about the site is closed
        // to an account that chooses it: browsing, favourites and messaging work as they always did.
        group.MapPost("/skip", async (HttpContext http, IUserRepository repo, IClock clock,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            await repo.SkipOnboardingAsync(userId, clock.UtcNow, ct);
            return Results.NoContent();
        }).WithName("SkipOnboarding");

        return app;
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
