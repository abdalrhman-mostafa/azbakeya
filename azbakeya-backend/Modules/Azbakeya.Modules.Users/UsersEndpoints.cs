using System.Security.Claims;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Users;

public sealed record ProfileUpdateRequest(string? FullName, string? WhatsappNumber, string? FacebookUrl, short? DistrictId, string? InstagramHandle = null,
    // The seller's own site and TikTok. Null leaves what is stored alone; an empty string clears it,
    // the same rule the other contact fields follow.
    string? WebsiteUrl = null, string? TikTokUrl = null);

/// <summary>
/// Closing your own account. The email is the deliberate act, typed out; the password is asked for
/// when the account has one, and a Google-only account has none.
/// </summary>
public sealed record DeleteAccountRequest(string? Email, string? Password);

public static class UsersEndpoints
{
    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    public static IEndpointRouteBuilder MapUsersEndpoints(this IEndpointRouteBuilder app)
    {
        var users = app.MapGroup("/api/users").WithTags("Users");

        // The seller card every public page renders. It answers with what a buyer needs to reach
        // the seller and nothing else: no email, no account phone, no district of a person who did
        // not set one.
        //
        // Contact details are published only for a seller who has something on sale. An account with
        // nothing listed is a buyer, and walking every id must not collect the WhatsApp numbers of
        // people who never offered anything. A buyer opening a live listing still gets them, because
        // that seller has an active listing by definition.
        users.MapGet("/{id:guid}/public", async (Guid id, IUserRepository repo,
            CancellationToken ct) =>
        {
            var profile = await repo.FindPublicProfileAsync(id, ct);
            if (profile is null) return Results.NotFound();

            return Results.Ok(new
            {
                id = profile.Id,
                displayName = profile.DisplayName,
                accountType = profile.AccountType,
                verified = profile.Verified,
                bio = profile.Bio,
                districtId = profile.DistrictId,
                createdAt = profile.CreatedAt,
                storeName = profile.StoreName,
                // The seller's own places online. Public, like the shop's address: they are how a
                // seller advertises itself, not a way to message it privately.
                websiteUrl = profile.WebsiteUrl,
                tiktokUrl = profile.TikTokUrl
            });
        }).RequireRateLimiting("public").WithName("PublicUserProfile");

        // A block is the person's own decision and takes effect on the next message: it stops
        // messages both ways, and it stops a new thread from starting in either direction. Only the
        // person who blocked can lift it, and nobody is told they were blocked.
        users.MapPost("/{id:guid}/block", async (Guid id, HttpContext http, IChatRepository chat,
            IUserRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (id == userId) return Results.Problem("You cannot block yourself.", statusCode: 400);
            if (await repo.FindByIdAsync(id, ct) is null) return Results.NotFound();

            await chat.BlockAsync(userId, id, ct);
            return Results.NoContent();
        }).RequireAuthorization().RequireRateLimiting("member-write").WithName("BlockUser");

        users.MapDelete("/{id:guid}/block", async (Guid id, HttpContext http, IChatRepository chat,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            await chat.UnblockAsync(userId, id, ct);
            return Results.NoContent();
        }).RequireAuthorization().WithName("UnblockUser");

        // The blocked list, with the name each id belongs to: the profile shows a person, not a guid.
        // A name comes from the same public profile every seller card uses, so nothing private is
        // read out to build it.
        users.MapGet("/me/blocks", async (HttpContext http, IChatRepository chat, IUserRepository repo,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var ids = await chat.BlockedIdsAsync(userId, ct);
            var items = new List<object>(ids.Count);
            foreach (var id in ids)
            {
                var profile = await repo.FindPublicProfileAsync(id, ct);
                items.Add(new { id, name = profile?.DisplayName ?? "Azbakeya user" });
            }

            return Results.Ok(new { items });
        }).RequireAuthorization().WithName("ListBlocks");

        // A copy of what the site holds about this account, for the account holder. One JSON file,
        // theirs to keep: no admin, no email to the operator, no waiting.
        users.MapGet("/me/export", async (HttpContext http, IUserRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var data = await repo.ExportAsync(userId, ct);
            if (data is null) return Results.Unauthorized();

            var json = JsonSerializer.SerializeToUtf8Bytes(data, new JsonSerializerOptions
            {
                WriteIndented = true
            });

            return Results.File(json, "application/json",
                $"azbakeya-account-{DateTimeOffset.UtcNow:yyyy-MM-dd}.json");
        }).RequireAuthorization().WithName("ExportMyAccount");

        // Closing the account is the account holder's own move, and it is irreversible from here:
        // the row is stamped and banned, contact details are cleared, listings come off the shop and
        // every session is revoked. A moderator can still see what happened, as with a deletion made
        // in the console.
        users.MapDelete("/me", async ([FromBody] DeleteAccountRequest? request, HttpContext http, IUserRepository repo,
            IPasswordHasher hasher, IClock clock, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var user = await repo.FindByIdAsync(userId, ct);
            if (user is null) return Results.Unauthorized();

            // An administrator is closed by another administrator: the site must not be able to lock
            // itself out of moderation from a profile page.
            if (user.AccountType == AccountType.ADMIN)
                return Results.Problem("An administrator account is closed by another administrator.",
                    statusCode: StatusCodes.Status403Forbidden);

            if (string.IsNullOrWhiteSpace(request?.Email) ||
                !string.Equals(request.Email.Trim(), user.Email, StringComparison.OrdinalIgnoreCase))
                return Results.ValidationProblem(Problem("email",
                    "Type the email address on this account to confirm."));

            if (user.PasswordHash is not null &&
                (string.IsNullOrEmpty(request?.Password) ||
                 !hasher.Verify(request.Password, user.PasswordHash)))
                return Results.ValidationProblem(Problem("password", "That password is not right."));

            var closed = await repo.CloseAccountAsync(userId, clock.UtcNow, ct);
            if (!closed)
                return Results.Problem("This account is already closed.",
                    statusCode: StatusCodes.Status409Conflict);

            return Results.NoContent();
        }).RequireAuthorization().WithName("DeleteMyAccount");

        users.MapPatch("/me", async (ProfileUpdateRequest request, HttpContext http,
            IUserRepository repo, ILocationRepository locations, CancellationToken ct) =>
        {
            var idClaim = http.User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (idClaim is null || !Guid.TryParse(idClaim, out var userId)) return Results.Unauthorized();

            // A patch may carry only the contact fields (the sell form does), so the name is only
            // checked when it is actually being changed.
            var current = await repo.FindByIdAsync(userId, ct);
            if (current is null) return Results.Unauthorized();

            var fullName = string.IsNullOrWhiteSpace(request.FullName)
                ? current.FullName
                : request.FullName.Trim();

            if (fullName.Length < 2)
                return Results.ValidationProblem(Problem("fullName", "Enter your full name."));

            if (request.DistrictId is { } districtId && !await locations.DistrictExistsAsync(districtId, ct))
                return Results.ValidationProblem(Problem("districtId", "Unknown district."));

            // Both contact fields are stored in the one shape the WhatsApp and Facebook buttons can
            // open, so a value that cannot be turned into a working link is refused here rather than
            // saved and silently broken on the listing page.
            // An omitted field is left alone; an empty string clears it. That way a patch from the
            // sell form (contact only) cannot wipe a name, and a patch from the profile cannot wipe
            // a number it did not mention.
            var errors = new Dictionary<string, string[]>();
            var whatsapp = current.WhatsappNumber;
            var facebook = current.FacebookUrl;
            var instagram = current.InstagramHandle;
            var website = current.WebsiteUrl;
            var tiktok = current.TikTokUrl;

            if (request.WhatsappNumber is not null)
            {
                whatsapp = string.IsNullOrWhiteSpace(request.WhatsappNumber)
                    ? null
                    : ContactLinks.NormalizeWhatsApp(request.WhatsappNumber);

                if (!string.IsNullOrWhiteSpace(request.WhatsappNumber) && whatsapp is null)
                    errors["whatsappNumber"] = new[]
                    {
                        "Enter a number that works internationally, for example +20 100 123 4567."
                    };
            }

            if (request.FacebookUrl is not null)
            {
                facebook = string.IsNullOrWhiteSpace(request.FacebookUrl)
                    ? null
                    : ContactLinks.NormalizeFacebook(request.FacebookUrl);

                if (!string.IsNullOrWhiteSpace(request.FacebookUrl) && facebook is null)
                    errors["facebookUrl"] = new[]
                    {
                        "Paste your profile link (facebook.com/your.name) or just your username."
                    };
            }

            if (request.InstagramHandle is not null)
            {
                instagram = string.IsNullOrWhiteSpace(request.InstagramHandle)
                    ? null
                    : ContactLinks.NormalizeInstagram(request.InstagramHandle);

                if (!string.IsNullOrWhiteSpace(request.InstagramHandle) && instagram is null)
                    errors["instagramHandle"] = new[]
                    {
                        "Paste your profile link (instagram.com/your.name) or just your username."
                    };
            }

            if (request.WebsiteUrl is not null)
            {
                website = string.IsNullOrWhiteSpace(request.WebsiteUrl)
                    ? null
                    : ContactLinks.NormalizeWebsite(request.WebsiteUrl);

                if (!string.IsNullOrWhiteSpace(request.WebsiteUrl) && website is null)
                    errors["websiteUrl"] = new[]
                    {
                        "Enter your site as an address, for example yourshop.com or https://yourshop.com."
                    };
            }

            if (request.TikTokUrl is not null)
            {
                tiktok = string.IsNullOrWhiteSpace(request.TikTokUrl)
                    ? null
                    : ContactLinks.NormalizeTikTok(request.TikTokUrl);

                if (!string.IsNullOrWhiteSpace(request.TikTokUrl) && tiktok is null)
                    errors["tiktokUrl"] = new[]
                    {
                        "Paste your profile link (tiktok.com/@your.name) or just your username."
                    };
            }

            if (errors.Count > 0) return Results.ValidationProblem(errors);

            await repo.UpdateProfileAsync(userId, fullName, whatsapp, facebook, instagram, website, tiktok,
                request.DistrictId ?? current.DistrictId, ct);
            return Results.NoContent();
        }).RequireAuthorization().WithName("UpdateProfile");

        var locations = app.MapGroup("/api/locations").WithTags("Locations");

        locations.MapGet("/governorates", async (ILocationRepository repo, CancellationToken ct) =>
        {
            var items = await repo.GetGovernoratesAsync(ct);
            return Results.Ok(new { items });
        }).WithName("Governorates");

        locations.MapGet("/districts", async (ILocationRepository repo, CancellationToken ct) =>
        {
            return Results.Ok(new { items = await repo.GetAllDistrictsAsync(ct) });
        }).WithName("ListAllDistricts");

        locations.MapGet("/governorates/{governorateId:int}/districts", async (int governorateId, ILocationRepository repo, CancellationToken ct) =>
        {
            var items = await repo.GetDistrictsAsync((short)governorateId, ct);
            return Results.Ok(new { items });
        }).WithName("Districts");

        return app;
    }
}
