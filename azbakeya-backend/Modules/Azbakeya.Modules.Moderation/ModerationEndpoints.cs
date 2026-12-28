using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Azbakeya.Modules.Catalog;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Modules.Moderation;

public sealed record ReportListingRequest(Guid ListingId, string? Reason, string? Details);

public sealed record ReviewReportRequest(bool Valid, string? Reason);

public sealed record AdminReasonRequest(string? Reason);

/// <summary>What an administrator sends to remove something. The reason is required for a delete.</summary>
public sealed record AdminDeleteRequest(string? Reason);

/// <summary>A role change from the console: what the account should be, and why.</summary>
public sealed record AdminRoleRequest(string? Role, string? Reason);

/// <summary>
/// A partial edit: every field is optional and a field that is absent is left exactly as it is, so a
/// form that shows the current values can send only what the administrator actually changed.
/// </summary>
public sealed record AdminListingEditRequest(
    string? Title, string? AuthorText, decimal? PriceEgp, string? Condition, int? GenreId, string? Description,
    string? Isbn13 = null, string? Language = null, int? GovernorateId = null, int? DistrictId = null,
    string? ListingType = null, int? Quantity = null, string? Publisher = null, string? CoverUrl = null,
    string? Edition = null, int? PageCount = null, short? PublicationYear = null,
    string? WhatsappNumber = null, string? FacebookUrl = null,
    /// <summary>
    /// Fields the admin emptied. A number has no empty value, so a null in the body can only mean
    /// "leave it as it is"; naming the field here is how the console says "clear it". A text field
    /// sent as an empty string means the same thing and needs no entry.
    /// </summary>
    string[]? Clear = null);

public static class ModerationEndpoints
{
    private static readonly string[] ReportReasons =
        { "PIRATED_COPY", "FAKE_PRICE", "ALREADY_SOLD", "SPAM", "INAPPROPRIATE" };

    public static IEndpointRouteBuilder MapModerationEndpoints(this IEndpointRouteBuilder app)
    {
        var moderation = app.MapGroup("/api/moderation").WithTags("Moderation").RequireAuthorization();

        moderation.MapPost("/reports", async (ReportListingRequest request, HttpContext http,
            IModerationRepository repo, IListingRepository listings, INotices notices, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            if (request.Reason is null || !ReportReasons.Contains(request.Reason))
                return Results.ValidationProblem(Problem("reason",
                    "Reason must be PIRATED_COPY, FAKE_PRICE, ALREADY_SOLD, SPAM or INAPPROPRIATE."));

            var listing = await listings.GetByIdAsync(request.ListingId, ct);
            if (listing is null) return Results.NotFound();
            if (listing.SellerId == userId)
                return Results.ValidationProblem(Problem("listingId", "You cannot report your own listing."));

            var (created, report) = await repo.CreateReportAsync(request.ListingId, userId, request.Reason,
                request.Details, ct);
            if (!created) return Results.Problem("You have already reported this listing.", statusCode: 409);

            // The reporter hears that the report arrived, once. The seller is never told who reported
            // them, and never told at all until a moderator acts.
            try { await notices.ReportReceiptAsync(userId, listing, report!.Id, ct); }
            catch { /* a notice never fails the report it describes */ }

            return Results.Created($"/api/moderation/reports/{report!.Id}", new { report });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("ReportListing");

        var admin = moderation.MapGroup("/admin").RequireAuthorization("Admin");

        // Plans are granted by hand until there is a payment provider: the admin decides who is on
        // one and for how long, and the account's own page says what it is on and until when. A plan
        // is what an account may publish, so it is granted to an account - a person and a shop are
        // asked the same question, and the console finds either one by searching its name.
        admin.MapGet("/plans", async (IBookstoreRepository stores, CancellationToken ct) =>
            Results.Ok(new { items = await stores.ListPlanCatalogueAsync(ct) })).WithName("AdminListPlans");

        admin.MapGet("/users/{userId:guid}/plan", async (Guid userId, IBookstoreRepository stores,
            CancellationToken ct) =>
            Results.Ok(await stores.GetPlanStateAsync(userId, ct))).WithName("GetUserPlan");

        admin.MapPost("/users/{userId:guid}/plan", async (Guid userId, GrantPlanRequest request, HttpContext http,
            IBookstoreRepository stores, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request.PlanCode))
                return Results.ValidationProblem(Problem("planCode", "Choose a plan."));
            if (string.IsNullOrWhiteSpace(request.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why this account is getting a plan."));
            var days = request.Days is > 0 and <= 3650 ? request.Days!.Value : 30;

            var granted = await stores.GrantPlanAsync(userId, request.PlanCode.Trim(), days, adminId,
                request.Reason.Trim(), ct);
            return granted is null
                ? Results.ValidationProblem(Problem("planCode", "Unknown plan."))
                : Results.Ok(new { plan = granted });
        }).WithName("GrantUserPlan");

        admin.MapPost("/users/{userId:guid}/plan/revoke", async (Guid userId, AdminReasonRequest request,
            HttpContext http, IBookstoreRepository stores, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why the plan is ending."));

            var revoked = await stores.RevokePlanAsync(userId, adminId, request.Reason.Trim(), ct);
            return revoked ? Results.NoContent() : Results.NotFound();
        }).WithName("RevokeUserPlan");

        admin.MapGet("/reports", async (string? status, IModerationRepository repo, CancellationToken ct) =>
        {
            var filter = string.IsNullOrWhiteSpace(status) ? "OPEN" : status.ToUpperInvariant();
            if (filter is not ("OPEN" or "REVIEWED_VALID" or "DISMISSED" or "ALL"))
                return Results.ValidationProblem(Problem("status", "Unknown report status."));

            var items = await repo.ListReportsAsync(filter == "ALL" ? null : filter, 200, ct);
            return Results.Ok(new { items });
        }).WithName("ListReports");

        admin.MapPost("/reports/{id:guid}/review", async (Guid id, ReviewReportRequest request, HttpContext http,
            IModerationRepository repo, IReservationRepository reservations, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = string.IsNullOrWhiteSpace(request.Reason) ? "Reviewed by moderator." : request.Reason.Trim();

            var reviewed = await repo.ReviewReportAsync(id, adminId, request.Valid, reason, ct);
            if (!reviewed) return Results.Problem("This report is not open or does not exist.", statusCode: 409);

            // Upholding a report hides the listing, and a hidden listing cannot be held.
            if (request.Valid && await repo.ReportListingIdAsync(id, ct) is { } hiddenListing)
            {
                try { await reservations.CloseForModerationAsync(hiddenListing, ct); }
                catch { /* the review stands even when the notice cannot be written */ }
            }

            return Results.Ok(new { reportId = id, status = request.Valid ? "REVIEWED_VALID" : "DISMISSED" });
        }).WithName("ReviewReport");

        admin.MapPost("/listings/{id:guid}/hide", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, IListingRepository listings, IReservationRepository reservations,
            INotices notices, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = Reason(request.Reason);

            var hidden = await repo.SetListingStatusAsync(id, adminId, null, "HIDE_LISTING", reason, true, ct);
            if (!hidden) return Results.NotFound();

            // A hidden listing cannot be held: the buyer is told their hold has ended, rather than
            // finding a page that says "reserved" about a book nobody can reach.
            try { await reservations.CloseForModerationAsync(id, ct); }
            catch { /* the hide stands even when the notice cannot be written */ }

            // Taking a listing down is the one removal the seller did not do themselves, so it is
            // the one worth telling them about.
            var removed = await listings.GetByIdAsync(id, ct);
            if (removed is not null)
            {
                try { await notices.RemovedAsync(removed, ct); }
                catch { /* a notice never fails the action it describes */ }
            }
            return Results.NoContent();
        }).WithName("HideListing");

        admin.MapPost("/listings/{id:guid}/restore", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var reason = Reason(request.Reason);

            var restored = await repo.SetListingStatusAsync(id, adminId, null, "RESTORE_LISTING", reason, false, ct);
            return restored ? Results.NoContent() : Results.NotFound();
        }).WithName("RestoreListing");

        admin.MapPost("/users/{id:guid}/suspend", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var suspended = await repo.SetUserStatusAsync(id, adminId, "SUSPEND_USER", "SUSPENDED",
                Reason(request.Reason), ct);
            return UserOutcome(suspended);
        }).WithName("SuspendUser");

        admin.MapPost("/users/{id:guid}/ban", async (Guid id, AdminReasonRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            var banned = await repo.SetUserStatusAsync(id, adminId, "BAN_USER", "BANNED", Reason(request.Reason), ct);
            return UserOutcome(banned);
        }).WithName("BanUser");

        // ---- the three destructive powers, and the two read models the console needs ----------

        admin.MapDelete("/listings/{id:guid}", async (Guid id, [FromBody] AdminDeleteRequest? request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request?.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why this listing is being deleted."));

            var deleted = await repo.DeleteListingAsync(id, adminId, request!.Reason!.Trim(), ct);
            return deleted
                ? Results.Ok(new { listingId = id, deleted = true })
                : Results.Problem("That listing does not exist or has already been deleted.", statusCode: 404);
        }).WithName("AdminDeleteListing");

        admin.MapDelete("/users/{id:guid}", async (Guid id, [FromBody] AdminDeleteRequest? request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request?.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why this account is being deleted."));
            if (id == adminId)
                return Results.Problem("You cannot delete your own account.", statusCode: 409);

            var deleted = await repo.DeleteUserAsync(id, adminId, request!.Reason!.Trim(), ct);
            return deleted == UserWriteOutcome.Done
                ? Results.Ok(new { userId = id, deleted = true })
                : UserOutcome(deleted);
        }).WithName("AdminDeleteUser");

        // Granting or revoking the administrator role, from the console. Until this existed the only
        // way was a manual database change with no record of who made it; now every change is a row
        // in moderation.actions with the administrator, the target and the reason.
        admin.MapPost("/users/{id:guid}/role", async (Guid id, AdminRoleRequest request, HttpContext http,
            IModerationRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (string.IsNullOrWhiteSpace(request.Role))
                return Results.ValidationProblem(Problem("role", "Say which role this account should have."));
            if (string.IsNullOrWhiteSpace(request.Reason))
                return Results.ValidationProblem(Problem("reason", "Say why the role is changing."));

            var role = request.Role!.Trim().ToUpperInvariant();
            if (role is not ("ADMIN" or "INDIVIDUAL" or "BOOKSTORE"))
                return Results.ValidationProblem(Problem("role", "That is not a role the site has."));

            var outcome = await repo.SetUserRoleAsync(id, adminId, role, request.Reason!.Trim(), ct);
            return outcome == UserWriteOutcome.Done
                ? Results.Ok(new { userId = id, role, changed = true })
                : UserOutcome(outcome);
        }).WithName("SetUserRole");

        // The form opens on this: every field a seller can set, and the photos, so an admin edits
        // what is really there rather than the six columns the user panel's row happens to carry.
        admin.MapGet("/listings/{id:guid}", async (Guid id, IModerationRepository repo, CancellationToken ct) =>
        {
            var listing = await repo.GetListingForEditAsync(id, ct);
            return listing is null ? Results.NotFound() : Results.Ok(listing);
        }).WithName("AdminGetListing");

        admin.MapPatch("/listings/{id:guid}", async (Guid id, AdminListingEditRequest request, HttpContext http,
            IModerationRepository repo, IListingRepository listings, ICatalogRepository catalog,
            ILocationRepository locations, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();

            var current = await listings.GetByIdAsync(id, ct);
            if (current is null)
                return Results.Problem("That listing does not exist or has been deleted.", statusCode: 404);

            var clear = (request.Clear ?? Array.Empty<string>())
                .Where(name => !string.IsNullOrWhiteSpace(name))
                .Select(name => name.Trim())
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            // A text the admin emptied is a field they cleared, which is the same answer as naming it
            // in Clear. The numbers have no empty value, so for those Clear is the only way to say it.
            string? Line(string? value, string name)
            {
                if (value is null) return null;
                var trimmed = value.Trim();
                if (trimmed.Length == 0) { clear.Add(name); return null; }
                return trimmed;
            }

            T? Number<T>(T? given, T? existing, string name) where T : struct =>
                clear.Contains(name) ? null : given ?? existing;

            // An empty title is a real answer here: a listing may carry none, and the site prints a
            // fallback. So the title is read as sent, not treated as "leave it alone".
            var title = request.Title?.Trim();

            var merged = new ListingValidator.Draft
            {
                Title = title ?? current.Title,
                AuthorText = clear.Contains("authorText") ? null : Line(request.AuthorText, "authorText") ?? current.AuthorText,
                Isbn13 = clear.Contains("isbn13") ? null : Line(request.Isbn13, "isbn13") ?? current.Isbn13,
                Language = Line(request.Language, "language") ?? current.Language,
                GenreId = (short)(Number(request.GenreId, (int)current.GenreId, "genreId") ?? current.GenreId),
                GovernorateId = (short)(Number(request.GovernorateId, (int)current.GovernorateId, "governorateId")
                                        ?? current.GovernorateId),
                DistrictId = (short)(Number(request.DistrictId, (int)current.DistrictId, "districtId")
                                     ?? current.DistrictId),
                ListingType = Line(request.ListingType, "listingType") ?? current.ListingType.ToString(),
                Condition = Line(request.Condition, "condition") ?? current.Condition.ToString(),
                Description = clear.Contains("description") ? null : Line(request.Description, "description") ?? current.Description,
                Publisher = clear.Contains("publisher") ? null : Line(request.Publisher, "publisher") ?? current.Publisher,
                Edition = clear.Contains("edition") ? null : Line(request.Edition, "edition") ?? current.Edition,
                PageCount = Number(request.PageCount, current.PageCount, "pageCount"),
                PublicationYear = Number(request.PublicationYear, current.PublicationYear, "publicationYear"),
                CoverUrl = clear.Contains("coverUrl") ? null : Line(request.CoverUrl, "coverUrl") ?? current.CoverUrl,
                PriceEgp = Number(request.PriceEgp, current.PriceEgp, "priceEgp"),
                Quantity = Number(request.Quantity, current.Quantity, "quantity") ?? current.Quantity,
                SourceMethod = current.SourceMethod.ToString(),
                Status = current.Status.ToString(),
                WhatsappNumber = clear.Contains("whatsappNumber")
                    ? null : Line(request.WhatsappNumber, "whatsappNumber") ?? current.WhatsappNumber,
                FacebookUrl = clear.Contains("facebookUrl")
                    ? null : Line(request.FacebookUrl, "facebookUrl") ?? current.FacebookUrl
            };

            // The same rules the seller's own form is held to, run on the listing as it would be
            // after this edit. An admin can fix a listing; they cannot save one the site would
            // refuse from its seller.
            var errors = ListingValidator.Validate(merged);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            if (request.GenreId is { } genreId && !await catalog.GenreExistsAsync((short)genreId, ct))
                return Results.ValidationProblem(Problem("genreId", "Unknown genre."));

            if ((request.GovernorateId is not null || request.DistrictId is not null)
                && !(await locations.GetDistrictsAsync(merged.GovernorateId, ct))
                    .Any(district => district.Id == merged.DistrictId))
                return Results.ValidationProblem(
                    Problem("districtId", "Choose a district inside the chosen governorate."));

            var edit = new AdminListingEdit(
                title, Line(request.AuthorText, "authorText"), Number(request.PriceEgp, (decimal?)null, "priceEgp"),
                Line(request.Condition, "condition")?.ToUpperInvariant(), request.GenreId,
                Line(request.Description, "description"),
                Isbn13: Line(request.Isbn13, "isbn13"),
                Language: Line(request.Language, "language"),
                GovernorateId: request.GovernorateId,
                DistrictId: request.DistrictId,
                ListingType: Line(request.ListingType, "listingType")?.ToUpperInvariant(),
                Quantity: request.Quantity,
                Publisher: Line(request.Publisher, "publisher"),
                CoverUrl: Line(request.CoverUrl, "coverUrl"),
                Edition: Line(request.Edition, "edition"),
                PageCount: request.PageCount,
                PublicationYear: request.PublicationYear,
                WhatsappNumber: Line(request.WhatsappNumber, "whatsappNumber"),
                FacebookUrl: Line(request.FacebookUrl, "facebookUrl"),
                Clear: clear.ToList());

            var changed = string.Join(", ", new (bool Set, string Name)[]
            {
                (edit.Title is not null, "title"), (edit.AuthorText is not null, "author"),
                (edit.PriceEgp is not null, "price"), (edit.Condition is not null, "condition"),
                (edit.GenreId is not null, "category"), (edit.Description is not null, "description"),
                (edit.Isbn13 is not null, "ISBN"), (edit.Language is not null, "language"),
                (edit.GovernorateId is not null, "governorate"), (edit.DistrictId is not null, "district"),
                (edit.ListingType is not null, "listing type"), (edit.Quantity is not null, "quantity"),
                (edit.Publisher is not null, "publisher"), (edit.CoverUrl is not null, "cover"),
                (edit.Edition is not null, "edition"), (edit.PageCount is not null, "page count"),
                (edit.PublicationYear is not null, "publication year"),
                (edit.WhatsappNumber is not null, "WhatsApp number"), (edit.FacebookUrl is not null, "Facebook link")
            }.Where(pair => pair.Set).Select(pair => pair.Name).Concat(
                clear.Select(name => $"cleared {name}")));

            if (changed.Length == 0)
                return Results.ValidationProblem(Problem("title", "Nothing to change."));

            var edited = await repo.EditListingAsync(id, adminId, edit, $"Edited {changed}.", ct);
            return edited
                ? Results.Ok(new { listingId = id, edited = changed })
                : Results.Problem("That listing does not exist or has been deleted.", statusCode: 404);
        }).WithName("AdminEditListing");

        // Photos, on the same audited path as the fields: the admin uploads exactly the way a seller
        // does - presign, upload, confirm - and every photo action leaves a line in the log.
        admin.MapPost("/listings/{id:guid}/photos/presign", async (Guid id, PresignPhotoRequest request,
            HttpContext http, IListingRepository repo, IObjectStorage storage, IConfiguration config,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (!storage.IsConfigured)
                return Results.Problem("Image storage is not configured on this server.", statusCode: 503);

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null) return Results.NotFound();

            var extension = ImageRules.ExtensionFor(request.ContentType);
            if (extension is null)
                return Results.ValidationProblem(Problem("contentType", "Images must be JPEG, PNG or WebP."));

            var maxBytes = config.GetValue("Storage:MaxUploadBytes", 5 * 1024 * 1024);
            if (request.SizeBytes <= 0) return Results.ValidationProblem(Problem("sizeBytes", "Unknown file size."));
            if (request.SizeBytes > maxBytes)
                return Results.ValidationProblem(Problem("sizeBytes",
                    $"Images must be under {maxBytes / (1024 * 1024)} MB."));

            if (await repo.CountPhotosAsync(id, ct) >= config.GetValue("Storage:MaxPhotosPerListing", 8))
                return Results.Problem("This listing already has the maximum number of photos.", statusCode: 409);

            var key = $"listings/{id:N}/{Guid.NewGuid():N}{extension}";
            var lifetime = TimeSpan.FromSeconds(config.GetValue("Storage:UploadUrlTtlSeconds", 900));
            var upload = storage.CreateUploadUrl(key, request.ContentType!, request.SizeBytes, lifetime);

            return Results.Ok(new PresignPhotoResponse(upload.Url, upload.ObjectKey, storage.PublicUrl(upload.ObjectKey),
                upload.ExpiresAt));
        }).WithName("AdminPresignListingPhoto");

        admin.MapPost("/listings/{id:guid}/photos", async (Guid id, ConfirmPhotoRequest request, HttpContext http,
            IModerationRepository moderation, IListingRepository repo, IObjectStorage storage, IConfiguration config,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();
            if (!storage.IsConfigured)
                return Results.Problem("Image storage is not configured on this server.", statusCode: 503);

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null) return Results.NotFound();

            var key = request.ObjectKey?.Trim();
            if (string.IsNullOrWhiteSpace(key) || !key.StartsWith($"listings/{id:N}/", StringComparison.Ordinal))
                return Results.ValidationProblem(Problem("objectKey", "Unknown upload."));

            var stored = await storage.StatAsync(key, ct);
            if (stored is null) return Results.ValidationProblem(Problem("objectKey", "Upload was not found in storage."));

            if (ImageRules.ExtensionFor(stored.ContentType) is null)
            {
                await storage.DeleteAsync(key, ct);
                return Results.ValidationProblem(Problem("objectKey", "The uploaded file is not a JPEG, PNG or WebP image."));
            }

            var maxBytes = config.GetValue("Storage:MaxUploadBytes", 5 * 1024 * 1024);
            if (stored.SizeBytes > maxBytes)
            {
                await storage.DeleteAsync(key, ct);
                return Results.ValidationProblem(Problem("objectKey", "The uploaded file is too large."));
            }

            var count = await repo.CountPhotosAsync(id, ct);
            var sortOrder = request.SortOrder ?? (short)(count + 1);
            var url = storage.PublicUrl(await storage.ServedKeyAsync(key, ct));
            var photo = await repo.AddPhotoAsync(id, url, sortOrder, ct);

            if (await repo.IsCoverMissingAsync(id, ct)) await repo.SetCoverAsync(id, url, ct);

            await moderation.RecordListingActionAsync(id, adminId, "EDIT_LISTING", "Added a photo.",
                new { photoId = photo.Id, imageUrl = url }, ct);

            return Results.Created($"/api/listings/{id}/photos/{photo.Id}",
                new PhotoResponse(photo.Id, photo.ImageUrl, photo.SortOrder));
        }).WithName("AdminConfirmListingPhoto");

        admin.MapDelete("/listings/{id:guid}/photos/{photoId:guid}", async (Guid id, Guid photoId, HttpContext http,
            IModerationRepository moderation, IListingRepository repo, IObjectStorage storage,
            ILoggerFactory logs, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null) return Results.NotFound();

            var photo = (await repo.GetPhotosAsync(id, ct)).FirstOrDefault(item => item.Id == photoId);
            if (photo is null || !await repo.DeletePhotoAsync(id, photoId, ct)) return Results.NotFound();

            // The row is gone, so the picture goes too: its URL keeps serving the object otherwise.
            if (storage.IsConfigured && storage.ObjectKeyFromUrl(photo.ImageUrl) is { } key)
            {
                try
                {
                    await storage.DeleteAsync(key, ct);
                }
                catch (Exception cause)
                {
                    logs.CreateLogger("Azbakeya.Modules.Moderation.DeletePhoto")
                        .LogWarning(cause, "The photo row was deleted but its object {Key} was not.", key);
                }
            }

            // A cover pointing at the photo that just went is a broken card, so it moves to the
            // first picture left, or to no picture at all.
            string? newCover = listing.CoverUrl;
            if (string.Equals(listing.CoverUrl, photo.ImageUrl, StringComparison.Ordinal))
            {
                var remaining = await repo.GetPhotosAsync(id, ct);
                newCover = remaining.Count > 0 ? remaining[0].ImageUrl : null;
                await repo.SetCoverAsync(id, newCover, ct);
            }

            await moderation.RecordListingActionAsync(id, adminId, "EDIT_LISTING", "Removed a photo.",
                new { photoId, imageUrl = photo.ImageUrl, cover = new { from = listing.CoverUrl, to = newCover } }, ct);

            return Results.NoContent();
        }).WithName("AdminDeleteListingPhoto");

        admin.MapPost("/listings/{id:guid}/photos/{photoId:guid}/cover", async (Guid id, Guid photoId, HttpContext http,
            IModerationRepository moderation, IListingRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } adminId) return Results.Unauthorized();

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null) return Results.NotFound();

            var photo = (await repo.GetPhotosAsync(id, ct)).FirstOrDefault(item => item.Id == photoId);
            if (photo is null) return Results.NotFound();

            await repo.SetCoverAsync(id, photo.ImageUrl, ct);
            await moderation.RecordListingActionAsync(id, adminId, "EDIT_LISTING", "Made a photo the cover.",
                new { photoId, cover = new { from = listing.CoverUrl, to = photo.ImageUrl } }, ct);

            return Results.NoContent();
        }).WithName("AdminSetListingCoverPhoto");

        // The console pages through this list a window at a time: `limit` is the window, `offset`
        // how far in it starts. Both are clamped, so a hand-written query cannot ask for everything
        // at once or walk backwards past the start.
        admin.MapGet("/users", async (string? q, int? limit, int? offset, IModerationRepository repo,
            CancellationToken ct) =>
        {
            var take = Math.Clamp(limit ?? 25, 1, 100);
            var skip = Math.Clamp(offset ?? 0, 0, 100_000);
            var users = await repo.SearchUsersAsync(q, take, skip, ct);
            return Results.Ok(new { items = users, query = q ?? string.Empty, offset = skip, limit = take });
        }).WithName("AdminSearchUsers");

        admin.MapGet("/users/{id:guid}", async (Guid id, IModerationRepository repo, CancellationToken ct) =>
        {
            var detail = await repo.GetUserAsync(id, ct);
            return detail is null ? Results.NotFound() : Results.Ok(detail);
        }).WithName("AdminGetUser");

        admin.MapGet("/stats", async (IModerationRepository repo, CancellationToken ct) =>
            Results.Ok(await repo.GetStatsAsync(ct))).WithName("AdminStats");

        return app;

    }

    private static string Reason(string? reason) =>
        string.IsNullOrWhiteSpace(reason) ? "Moderation action." : reason.Trim();

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    /// <summary>
    /// One place where a refused write becomes a sentence the console shows. The two refusals that
    /// matter - your own account, and the last administrator - are 409s, because the request is
    /// well formed and the state is what says no.
    /// </summary>
    private static IResult UserOutcome(UserWriteOutcome outcome) => outcome switch
    {
        UserWriteOutcome.Done => Results.NoContent(),
        UserWriteOutcome.NotFound => Results.Problem("That account does not exist or has already been deleted.",
            statusCode: StatusCodes.Status404NotFound),
        UserWriteOutcome.NotActive => Results.Problem(
            "That account is deleted or banned. Its role is not a thing to change.",
            statusCode: StatusCodes.Status409Conflict),
        UserWriteOutcome.Self => Results.Problem(
            "You cannot do this to your own account. Another administrator has to.",
            statusCode: StatusCodes.Status409Conflict),
        UserWriteOutcome.Busy => Results.Problem(
            "Another console action crossed this one, so nothing was written. Try again.",
            statusCode: StatusCodes.Status409Conflict),
        UserWriteOutcome.LastAdmin => Results.Problem(
            "This is the last administrator. Removing them would close the console for good.",
            statusCode: StatusCodes.Status409Conflict),
        _ => Results.Problem("That did not go through.", statusCode: StatusCodes.Status500InternalServerError),
    };
}

/// <summary>A plan to put a store on, and how long for. Days defaults to thirty when omitted.</summary>
public sealed record GrantPlanRequest(string? PlanCode, int? Days, string? Reason);
