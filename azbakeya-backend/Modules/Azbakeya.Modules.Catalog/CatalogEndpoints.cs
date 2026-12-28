using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Azbakeya.Domain.Users;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Modules.Catalog;

public sealed record ContactClickRequest(string? Channel);

public static class CatalogEndpoints
{
    private const int MaxPageSize = 60;

    public static IEndpointRouteBuilder MapCatalogEndpoints(this IEndpointRouteBuilder app)
    {
        var catalog = app.MapGroup("/api").WithTags("Catalog");

        catalog.MapGet("/genres", async (ICatalogRepository repo, CancellationToken ct) =>
            Results.Ok(new { items = await repo.GetGenresAsync(ct) })).WithName("ListGenres");

        catalog.MapGet("/catalog/books", async (string? q, int? limit, ICatalogRepository repo, CancellationToken ct) =>
        {
            var take = Math.Clamp(limit ?? 20, 1, 50);
            var books = await repo.SearchMasterBooksAsync(q, take, ct);
            return Results.Ok(new { items = books });
        }).WithName("SearchCatalogBooks");

        catalog.MapPost("/catalog/books", async (CreateBookRequest request, HttpContext http,
            ICatalogRepository repo, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is null) return Results.Unauthorized();

            if (string.IsNullOrWhiteSpace(request.TitleAr) && string.IsNullOrWhiteSpace(request.TitleEn))
                return Results.ValidationProblem(Problem("titleAr", "Enter the title in Arabic or English."));

            if (request.Language is not null && !ListingValidator.Languages.Contains(request.Language))
                return Results.ValidationProblem(Problem("language", "Unsupported language."));

            if (!string.IsNullOrWhiteSpace(request.Isbn13) && !ListingValidator.IsValidIsbn13(request.Isbn13))
                return Results.ValidationProblem(Problem("isbn13", "ISBN-13 must be 13 digits with a valid check digit."));

            var title = request.TitleAr?.Trim() ?? request.TitleEn!.Trim();
            var book = await repo.CreateMasterBookAsync(
                new NewMasterBook(request.TitleEn, request.TitleAr, title, request.GenreId, request.Description), ct);

            BookEdition? edition = null;
            if (!string.IsNullOrWhiteSpace(request.Isbn13) || request.Publisher is not null)
            {
                var existing = string.IsNullOrWhiteSpace(request.Isbn13)
                    ? null
                    : await repo.FindEditionByIsbnAsync(request.Isbn13!, ct);

                edition = existing ?? await repo.CreateEditionAsync(new NewBookEdition(
                    book.Id, request.Isbn13, request.Publisher, request.Language ?? "ar",
                    request.PublicationYear, request.CoverFormat, null, "USER"), ct);
            }

            return Results.Created($"/api/catalog/books/{book.Id}", new BookResponse(
                book.Id, book.TitleAr, book.TitleEn, book.GenreId, edition?.Id, edition?.Isbn13,
                edition?.Publisher, edition?.Language, edition?.PublicationYear));
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("CreateCatalogBook");

        // The list a scraper walks to find every seller id. Rate limited per address, generously,
        // because server-rendered browse pages call this from the proxy's address.
        catalog.MapGet("/listings", async (HttpRequest request, IListingRepository repo, CancellationToken ct) =>
        {
            if (!TryParseQuery(request, out var query, out var problem)) return problem!;
            var page = await repo.SearchAsync(query, ct);
            return Results.Ok(PagedResponse<ListingResponse>.From(
                page.Items.Select(l => ListingMapper.ToResponse(l, Array.Empty<ListingPhoto>())).ToList(),
                query.Page, query.PageSize, page.Total));
        }).RequireRateLimiting("public").WithName("SearchListings");

        // The numbers beside each genre in the browse index and the category strip.
        catalog.MapGet("/listings/genre-counts", async (IListingRepository repo, CancellationToken ct) =>
        {
            var counts = await repo.GenreCountsAsync(ct);
            return Results.Ok(new { items = counts });
        }).WithName("GenreCounts");

        catalog.MapGet("/listings/mine", async (HttpContext http, IListingRepository repo,
            IReservationRepository reservations, int? page, int? pageSize, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var p = Math.Max(page ?? 1, 1);
            var size = Math.Clamp(pageSize ?? 20, 1, MaxPageSize);
            var result = await repo.ListBySellerAsync(userId, p, size, ct);

            // The dashboard row of a held book says who is holding it and how long is left, so the
            // holds for this page travel with the rows. The seller is the reader, so the holder's
            // name is theirs to see.
            var holds = await reservations.GetLiveHoldsAsync(result.Items.Select(l => l.Id).ToList(), ct);

            return Results.Ok(PagedResponse<ListingResponse>.From(
                result.Items.Select(l => ListingMapper.ToResponse(l, Array.Empty<ListingPhoto>(),
                    HoldMapper.For(holds.GetValueOrDefault(l.Id), userId, l.SellerId))).ToList(),
                p, size, result.Total));
        }).RequireAuthorization().WithName("MyListings");

        // What the seller's own listings have done. Authorised and scoped to the caller: a
        // listing's view and contact numbers are the seller's business, not the catalogue's.
        catalog.MapGet("/listings/mine/numbers", async (HttpContext http, IListingRepository repo,
            CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var rows = await repo.SellerNumbersAsync(userId, ct);
            return Results.Ok(new SellerNumbersResponse(
                rows.Sum(r => r.Views),
                rows.Sum(r => r.Contacts),
                rows.Select(r => new ListingNumbersResponse(r.ListingId, r.Title, r.Views, r.Contacts)).ToList()));
        }).RequireAuthorization().WithName("MyListingNumbers");

        catalog.MapGet("/listings/{id:guid}", async (Guid id, HttpContext http, IListingRepository repo,
            IReservationRepository reservations, CancellationToken ct) =>
        {
            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null) return Results.NotFound();

            // A draft, a listing under review or an expired one is the seller's business. The
            // id alone does not open it: the seller still sees their own, and an admin reviewing it
            // still sees it, but nobody else can read a listing that is not on sale.
            //
            // A reserved or sold book is different. It was on sale, so its link is out there: in a
            // message, in a shop's printed code, in a search result. Its page stays open and says
            // plainly that it is taken, because a 404 reads as "this book never existed" and sends
            // the reader looking for something that is not the problem.
            var taken = listing.Status is ListingStatus.RESERVED or ListingStatus.SOLD
                or ListingStatus.EXCHANGED;
            if (!taken && listing.Status != ListingStatus.ACTIVE && !CanSeeUnpublished(http, listing.SellerId))
                return Results.NotFound();

            var photos = await repo.GetPhotosAsync(id, ct);

            // One view per viewer per listing per day, so a refresh or a loop does not move the
            // seller's numbers. The write is a single statement, safe to do inline.
            if (listing.Status == ListingStatus.ACTIVE)
                await repo.TryRecordViewAsync(id, ViewerKey(http), ct);

            // Why it is off the shelf, when it is: a buyer's hold, an accepted exchange, or the
            // seller's own hold. The page says which, and only the seller and the holder are told
            // who the buyer is.
            var hold = await reservations.GetLiveHoldAsync(id, ct);

            return Results.Ok(new
            {
                listing = ListingMapper.ToResponse(listing, photos,
                    HoldMapper.For(hold, CurrentUserId(http), listing.SellerId))
            });
        }).WithName("GetListing");

        catalog.MapPost("/listings", async (CreateListingRequest request, HttpContext http,
            IListingRepository repo, ICatalogRepository catalogRepo, IBookstoreRepository bookstores,
            ILocationRepository locations, IObjectStorage storage, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var accountType = http.User.FindFirstValue("account_type");
            // Everyone who can be signed in can sell, an administrator included: moderation is a
            // role, not a reason to lose the ability to use the marketplace. See AccountRoles.
            if (!AccountRoles.CanSell(accountType))
                return Results.Problem("This account cannot create listings.", statusCode: 403);

            var draft = new ListingValidator.Draft
            {
                Title = request.Title,
                AuthorText = request.AuthorText,
                Isbn13 = request.Isbn13,
                Language = request.Language ?? "ar",
                GenreId = request.GenreId,
                GovernorateId = request.GovernorateId,
                DistrictId = request.DistrictId,
                ListingType = request.ListingType,
                Condition = request.Condition,
                Description = request.Description,
                Publisher = request.Publisher,
                Edition = request.Edition,
                PageCount = request.PageCount,
                PublicationYear = request.PublicationYear,
                CoverUrl = request.CoverUrl,
                PriceEgp = request.PriceEgp,
                Quantity = request.Quantity,
                SourceMethod = request.SourceMethod,
                // Always a draft. Publishing is its own call, and the client cannot skip it.
                Status = nameof(ListingStatus.DRAFT),
                WhatsappNumber = NormalizeWhatsapp(request.WhatsappNumber),
                FacebookUrl = NormalizeFacebook(request.FacebookUrl)
            };

            var errors = ListingValidator.Validate(draft);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            if (!await catalogRepo.GenreExistsAsync(request.GenreId, ct))
                return Results.ValidationProblem(Problem("genreId", "Unknown genre."));

            // The district and the governorate are one place. A pair that does not exist is a field
            // error here, rather than a composite foreign key violation that comes back as a 500.
            if (!await DistrictIsInGovernorateAsync(locations, draft.GovernorateId, draft.DistrictId, ct))
                return Results.ValidationProblem(
                    Problem("districtId", "Choose a district inside the chosen governorate."));

            // The edition a listing points at already knows its year, so a listing attached to one
            // inherits it rather than asking the seller to type what the catalogue holds.
            BookEdition? linkedEdition = null;
            if (request.BookEditionId is { } editionId)
            {
                linkedEdition = await catalogRepo.GetEditionAsync(editionId, ct);
                if (linkedEdition is null)
                    return Results.ValidationProblem(Problem("bookEditionId", "Unknown book edition."));
            }

            if (await CoverMustBeStoredAsync(draft.CoverUrl, storage, ct) is { } coverProblem)
                return coverProblem;

            var listing = await repo.CreateAsync(new NewListing
            {
                SellerId = userId,
                SellerType = AccountRoles.SellingType(accountType),
                BookEditionId = request.BookEditionId,
                // The column is not nullable: no title is stored as an empty one, and every
                // surface prints its own fallback rather than the empty string.
                Title = (draft.Title ?? string.Empty).Trim(),
                AuthorText = draft.AuthorText?.Trim(),
                Isbn13 = string.IsNullOrWhiteSpace(draft.Isbn13) ? null : draft.Isbn13.Trim(),
                Language = draft.Language!,
                GenreId = draft.GenreId,
                GovernorateId = draft.GovernorateId,
                DistrictId = draft.DistrictId,
                ListingType = Enum.Parse<ListingType>(draft.ListingType!, true),
                Condition = Enum.Parse<ListingCondition>(draft.Condition!, true),
                Description = draft.Description,
                Publisher = draft.Publisher?.Trim(),
                Edition = draft.Edition?.Trim(),
                PageCount = draft.PageCount,
                PublicationYear = draft.PublicationYear ?? linkedEdition?.PublicationYear,
                CoverUrl = draft.CoverUrl?.Trim(),
                PriceEgp = draft.PriceEgp,
                Quantity = draft.Quantity,
                SourceMethod = Enum.Parse<SourceMethod>(draft.SourceMethod!, true),
                Status = Enum.Parse<ListingStatus>(draft.Status!, true),
                WhatsappNumber = draft.WhatsappNumber,
                FacebookUrl = draft.FacebookUrl
            }, ct);

            return Results.Created($"/api/listings/{listing.Id}",
                new { listing = ListingMapper.ToResponse(listing, Array.Empty<ListingPhoto>()) });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("CreateListing");

        catalog.MapPatch("/listings/{id:guid}", async (Guid id, UpdateListingRequest request, HttpContext http,
            IListingRepository repo, ICatalogRepository catalogRepo, ILocationRepository locations,
            IObjectStorage storage, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();

            var current = await repo.GetByIdAsync(id, ct);
            if (current is null || current.SellerId != userId) return Results.NotFound();
            if (ListingTransitions.IsClosed(current.Status))
                return Results.Problem("A sold or exchanged listing can no longer be edited.", statusCode: 409);

            var merged = new ListingValidator.Draft
            {
                Title = request.Title ?? current.Title,
                AuthorText = request.AuthorText ?? current.AuthorText,
                Isbn13 = request.Isbn13 ?? current.Isbn13,
                Language = request.Language ?? current.Language,
                GenreId = request.GenreId ?? current.GenreId,
                GovernorateId = request.GovernorateId ?? current.GovernorateId,
                DistrictId = request.DistrictId ?? current.DistrictId,
                ListingType = request.ListingType ?? current.ListingType.ToString(),
                Condition = request.Condition ?? current.Condition.ToString(),
                Description = request.Description ?? current.Description,
                Publisher = request.Publisher ?? current.Publisher,
                Edition = request.Edition ?? current.Edition,
                PageCount = request.PageCount ?? current.PageCount,
                PublicationYear = request.PublicationYear ?? current.PublicationYear,
                CoverUrl = request.CoverUrl ?? current.CoverUrl,
                PriceEgp = request.PriceEgp ?? current.PriceEgp,
                Quantity = request.Quantity ?? current.Quantity,
                SourceMethod = current.SourceMethod.ToString(),
                Status = current.Status.ToString()
            };

            // Switching to EXCHANGE must drop the price, which the request cannot express by omission.
            if (request.ListingType is not null
                && Enum.TryParse<ListingType>(request.ListingType, true, out var newType)
                && newType == ListingType.EXCHANGE)
            {
                merged = merged with { PriceEgp = null };
            }

            var errors = ListingValidator.Validate(merged);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            if (request.GenreId is { } genreId && !await catalogRepo.GenreExistsAsync(genreId, ct))
                return Results.ValidationProblem(Problem("genreId", "Unknown genre."));

            if ((request.GovernorateId is not null || request.DistrictId is not null)
                && !await DistrictIsInGovernorateAsync(locations, merged.GovernorateId, merged.DistrictId, ct))
                return Results.ValidationProblem(
                    Problem("districtId", "Choose a district inside the chosen governorate."));

            // Only a cover this request is changing is checked. A listing that already carries a URL
            // for an object that never landed must still be editable: that is how a seller replaces
            // the photo, and refusing the whole save would trap them on the broken listing.
            if (request.CoverUrl is not null
                && !string.Equals(request.CoverUrl.Trim(), current.CoverUrl?.Trim(), StringComparison.Ordinal)
                && await CoverMustBeStoredAsync(request.CoverUrl, storage, ct) is { } coverProblem)
                return coverProblem;

            var patch = new ListingPatch
            {
                Title = request.Title?.Trim(),
                AuthorText = request.AuthorText,
                Isbn13 = request.Isbn13,
                Language = request.Language,
                GenreId = request.GenreId,
                GovernorateId = request.GovernorateId,
                DistrictId = request.DistrictId,
                ListingType = request.ListingType is null ? null : Enum.Parse<ListingType>(request.ListingType, true),
                Condition = request.Condition is null ? null : Enum.Parse<ListingCondition>(request.Condition, true),
                Description = request.Description,
                Publisher = request.Publisher?.Trim(),
                Edition = request.Edition?.Trim(),
                PageCount = request.PageCount,
                PublicationYear = request.PublicationYear,
                CoverUrl = request.CoverUrl?.Trim(),
                PriceEgp = request.ListingType is not null ? merged.PriceEgp : request.PriceEgp,
                Quantity = request.Quantity,
                WhatsappNumber = NormalizeWhatsapp(request.WhatsappNumber),
                FacebookUrl = NormalizeFacebook(request.FacebookUrl)
            };

            if (!await repo.UpdateAsync(id, userId, patch, ct))
                return Results.Problem("Nothing to update.", statusCode: 400);

            var updated = await repo.GetByIdAsync(id, ct);
            var photos = await repo.GetPhotosAsync(id, ct);
            return Results.Ok(new { listing = ListingMapper.ToResponse(updated!, photos) });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("UpdateListing");

        catalog.MapPost("/listings/{id:guid}/status", async (Guid id, ChangeStatusRequest request, HttpContext http,
            IListingRepository repo, IReservationRepository reservations, INotices notices,
            IOutboxWriter outbox, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();

            if (request.Status is null || !Enum.TryParse<ListingStatus>(request.Status, true, out var target))
                return Results.ValidationProblem(Problem("status", "Unknown listing status."));
            if (!ListingTransitions.IsSellerAssignable(target))
                return Results.ValidationProblem(Problem("status", "A seller cannot set that status."));

            var current = await repo.GetByIdAsync(id, ct);
            if (current is null || current.SellerId != userId) return Results.NotFound();

            if (!ListingValidator.IsAllowedTransition(current.Status, target))
                return Results.Problem($"A listing cannot move from {current.Status} to {target}.", statusCode: 409);

            if (target == ListingStatus.ACTIVE && current.Quantity < 1)
                return Results.ValidationProblem(Problem("quantity", "Add stock before activating the listing."));

            var soldAt = target is ListingStatus.SOLD or ListingStatus.EXCHANGED ? DateTimeOffset.UtcNow : (DateTimeOffset?)null;

            // Every move out of RESERVED ends the live hold in the same transaction, under the status
            // the move deserves: sold elsewhere when the seller sold it to someone else, released
            // when it goes back on the shelf. When nobody is holding it, the plain status update is
            // the whole change.
            var closedTheHold = current.Status == ListingStatus.RESERVED
                && target != ListingStatus.RESERVED
                && await reservations.CloseForSellerStatusAsync(id, userId, target, ct);
            if (!closedTheHold)
                await repo.UpdateStatusAsync(id, userId, target, soldAt, ct);

            var updated = await repo.GetByIdAsync(id, ct);

            // A listing going live for the first time: the seller gets its link to share. Nothing is
            // said about a status they set on a listing that was already published, and nothing at
            // all about a listing they mark sold or remove themselves.
            if (target == ListingStatus.ACTIVE && current.Status == ListingStatus.DRAFT && updated is not null)
            {
                try { await notices.PublishedAsync(updated, ct); }
                catch { /* a notice never fails the change it describes */ }

                // And the readers who follow the shop hear that something new is on the shelf. It
                // is here rather than in CreateListing because a new listing is a draft until this
                // call publishes it: a notice at creation would announce a book nobody can open,
                // and a seller who saves a draft and comes back tomorrow would have told the whole
                // shop about it twice.
                //
                // The event, not the send: a shop with thousands of followers must not make the
                // seller wait while their rows and pushes go out, and a push service that is slow
                // must never be the reason a book cannot be published. The worker delivers it, and
                // the rows it writes are refreshes, so a redelivery cannot stack a second one.
                try
                {
                    await outbox.PublishAsync(OutboxEventTypes.ListingPublished, "listing", updated.Id,
                        new { sellerId = updated.SellerId, listingId = updated.Id, title = updated.Title }, ct);
                }
                catch { /* the book is on the shelf; the notice is the courtesy that follows it */ }

                // And the administrators hear about a listing that went up with a hole in it, once
                // per listing, with what is wrong named. Claimed on the listing, so publishing,
                // editing and publishing again does not ask a second time.
                var reasons = NeedsLook.Reasons(updated, await repo.CountPhotosAsync(id, ct));
                if (reasons.Count > 0)
                {
                    try { await notices.ListingNeedsLookAsync(updated, reasons, ct); }
                    catch { /* a notice never fails the change it describes */ }
                }
            }
            return Results.Ok(new { listing = ListingMapper.ToResponse(updated!, await repo.GetPhotosAsync(id, ct)) });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("ChangeListingStatus");

        catalog.MapPost("/listings/{id:guid}/photos/presign", async (Guid id, PresignPhotoRequest request, HttpContext http,
            IListingRepository repo, IObjectStorage storage, IConfiguration config, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            if (!storage.IsConfigured)
                return Results.Problem("Image storage is not configured on this server.", statusCode: 503);

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null || listing.SellerId != userId) return Results.NotFound();

            var extension = ImageRules.ExtensionFor(request.ContentType);
            if (extension is null)
                return Results.ValidationProblem(Problem("contentType", "Images must be JPEG, PNG or WebP."));

            var maxBytes = config.GetValue("Storage:MaxUploadBytes", 5 * 1024 * 1024);
            if (request.SizeBytes <= 0) return Results.ValidationProblem(Problem("sizeBytes", "Unknown file size."));
            if (request.SizeBytes > maxBytes)
                return Results.ValidationProblem(Problem("sizeBytes", $"Images must be under {maxBytes / (1024 * 1024)} MB."));

            if (await repo.CountPhotosAsync(id, ct) >= config.GetValue("Storage:MaxPhotosPerListing", 8))
                return Results.Problem("This listing already has the maximum number of photos.", statusCode: 409);

            var key = $"listings/{id:N}/{Guid.NewGuid():N}{extension}";
            var lifetime = TimeSpan.FromSeconds(config.GetValue("Storage:UploadUrlTtlSeconds", 900));

            // The size goes into the signature, not just into the check above: S3 then refuses an
            // object larger than the number the API approved. The check here is what keeps an
            // oversized claim out of the bucket in the first place; the signature is what keeps a
            // client from ignoring the claim.
            var upload = storage.CreateUploadUrl(key, request.ContentType!, request.SizeBytes, lifetime);

            return Results.Ok(new PresignPhotoResponse(upload.Url, upload.ObjectKey, storage.PublicUrl(upload.ObjectKey), upload.ExpiresAt));
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("upload").WithName("PresignListingPhoto");

        catalog.MapPost("/listings/{id:guid}/photos", async (Guid id, ConfirmPhotoRequest request, HttpContext http,
            IListingRepository repo, IObjectStorage storage, IConfiguration config, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            if (!storage.IsConfigured)
                return Results.Problem("Image storage is not configured on this server.", statusCode: 503);

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null || listing.SellerId != userId) return Results.NotFound();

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

            // The uploaded object is the original; the copy the site serves is the smaller one the
            // upload route re-encoded beside it. When there is no copy (a file that could not be
            // decoded, or one already small enough), the original is what the browser gets.
            var url = storage.PublicUrl(await storage.ServedKeyAsync(key, ct));
            var photo = await repo.AddPhotoAsync(id, url, sortOrder, ct);

            if (await repo.IsCoverMissingAsync(id, ct)) await repo.SetCoverAsync(id, url, ct);

            return Results.Created($"/api/listings/{id}/photos/{photo.Id}",
                new PhotoResponse(photo.Id, photo.ImageUrl, photo.SortOrder));
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("ConfirmListingPhoto");

        catalog.MapPost("/listings/{id:guid}/contact-click", async (Guid id, ContactClickRequest request,
            HttpContext http, IListingRepository repo, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();

            var channel = request.Channel?.ToUpperInvariant();
            if (channel is not ("WHATSAPP" or "FACEBOOK"))
                return Results.ValidationProblem(Problem("channel", "Channel must be WHATSAPP or FACEBOOK."));

            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null || listing.Status != ListingStatus.ACTIVE) return Results.NotFound();
            if (listing.SellerId == userId)
                return Results.Problem("This is your own listing.", statusCode: 400);

            await repo.RecordContactClickAsync(id, listing.SellerId, userId, channel, ct);
            return Results.NoContent();
        }).RequireAuthorization().WithName("RecordContactClick");

        catalog.MapDelete("/listings/{id:guid}/photos/{photoId:guid}", async (Guid id, Guid photoId, HttpContext http,
            IListingRepository repo, IObjectStorage storage, ILoggerFactory logs, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var listing = await repo.GetByIdAsync(id, ct);
            if (listing is null || listing.SellerId != userId) return Results.NotFound();

            var photo = (await repo.GetPhotosAsync(id, ct)).FirstOrDefault(item => item.Id == photoId);
            if (photo is null || !await repo.DeletePhotoAsync(id, photoId, ct)) return Results.NotFound();

            // The row is gone, so the picture has to go too: its URL keeps serving the object
            // otherwise, and a seller who deletes a photo of themselves expects it to be gone.
            if (storage.IsConfigured && storage.ObjectKeyFromUrl(photo.ImageUrl) is { } key)
            {
                try
                {
                    await storage.DeleteAsync(key, ct);
                }
                catch (Exception cause)
                {
                    // A storage miss must not put the row back: the seller was told it is deleted.
                    logs.CreateLogger("Azbakeya.Modules.Catalog.DeletePhoto")
                        .LogWarning(cause, "The photo row was deleted but its object {Key} was not.", key);
                }
            }

            // A cover pointing at the photo that just went is a broken card, so it moves to the
            // first picture left, or to no picture at all.
            if (string.Equals(listing.CoverUrl, photo.ImageUrl, StringComparison.Ordinal))
            {
                var remaining = await repo.GetPhotosAsync(id, ct);
                await repo.SetCoverAsync(id, remaining.Count > 0 ? remaining[0].ImageUrl : null, ct);
            }

            return Results.NoContent();
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("DeleteListingPhoto");

        return app;
    }

    /// <summary>
    /// A stable, non-identifying key for the person reading: their account when signed in,
    /// otherwise their address hashed with the site's own salt. Only ever compared, never shown.
    /// </summary>
    private static string ViewerKey(HttpContext http)
    {
        var account = CurrentUserId(http);
        var subject = account is not null
            ? $"user:{account}"
            : $"address:{http.Connection.RemoteIpAddress?.ToString() ?? "unknown"}";
        var hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(subject));
        return Convert.ToHexString(hash)[..32];
    }

    private static Guid? CurrentUserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    /// <summary>The seller, or an admin who may be reviewing it. Nobody else.</summary>
    private static bool CanSeeUnpublished(HttpContext http, Guid sellerId) =>
        CurrentUserId(http) == sellerId
        || http.User.FindFirstValue("account_type") == "ADMIN";

    /// <summary>Whether a district exists inside a governorate, the pair catalog.listings requires.</summary>
    private static async Task<bool> DistrictIsInGovernorateAsync(
        ILocationRepository locations, short governorateId, short districtId, CancellationToken ct)
    {
        var districts = await locations.GetDistrictsAsync(governorateId, ct);
        return districts.Any(district => district.Id == districtId);
    }

    /// <summary>
    /// A number typed for this listing, in the E.164 shape the rest of the app stores. Empty means
    /// "no number of its own", which is not the same as the account's: the listing falls back to the
    /// account only when it has none.
    /// </summary>
    private static string? NormalizeWhatsapp(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        return PhoneNumbers.TryNormalize(raw, out var normalized, out _) ? normalized : raw.Trim();
    }

    private static string? NormalizeFacebook(string? raw) =>
        string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();

    /// <summary>
    /// A cover URL that names this site's own storage must name an object that is actually there.
    ///
    /// A listing used to be able to record a cover for a photo whose upload never finished: the
    /// browser held the URL from the presign, the PUT was refused (the site's CSP blocks a
    /// cross-origin upload), and the form saved the listing anyway. Every card then pointed at an
    /// object that was never written. Confirm-photo has always checked; this is the other way a
    /// cover URL arrives, in the listing body itself.
    /// </summary>
    private static async Task<IResult?> CoverMustBeStoredAsync(
        string? coverUrl, IObjectStorage storage, CancellationToken ct)
    {
        var trimmed = coverUrl?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;

        var isAbsolute = trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase);

        var key = storage.ObjectKeyFromUrl(trimmed);
        if (key is null)
        {
            // A full URL on another host is a cover this site only links to, such as Open Library.
            // A relative path that is not ours is a photo nothing can serve.
            return isAbsolute
                ? null
                : Results.ValidationProblem(
                    Problem("coverUrl", "That cover is not a photo this site can show."));
        }

        if (!storage.IsConfigured) return null;
        if (await storage.StatAsync(key, ct) is null)
            return Results.ValidationProblem(
                Problem("coverUrl", "That photo did not finish uploading. Add it again."));

        return null;
    }

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    private static bool TryParseQuery(HttpRequest request, out ListingQuery query, out IResult? problem)
    {
        query = new ListingQuery();
        var problemLocal = (IResult?)null;
        problem = null;
        var q = request.Query;

        var page = int.TryParse(q["page"], out var p) ? p : 1;
        var pageSize = int.TryParse(q["pageSize"], out var ps) ? ps : 20;
        if (page < 1 || pageSize < 1 || pageSize > MaxPageSize)
        {
            problem = Results.ValidationProblem(Problem("page", $"Page must be 1 or more and pageSize between 1 and {MaxPageSize}."));
            return false;
        }

        var sort = SortOrder.NEWEST;
        if (!string.IsNullOrWhiteSpace(q["sort"]))
        {
            var raw = q["sort"].ToString();
            // Eight orders: four keys, each in both directions. A value the API does not know is
            // refused rather than quietly replaced, so a client cannot believe it sorted when it did
            // not. The address bar is the layer that falls back, not this one.
            sort = raw.ToLowerInvariant() switch
            {
                "newest" => SortOrder.NEWEST,
                "oldest" => SortOrder.OLDEST,
                "price_asc" or "priceasc" => SortOrder.PRICE_ASC,
                "price_desc" or "pricedesc" => SortOrder.PRICE_DESC,
                "pages_asc" or "pagesasc" => SortOrder.PAGES_ASC,
                "pages_desc" or "pagesdesc" => SortOrder.PAGES_DESC,
                "published_asc" or "publishedasc" => SortOrder.PUBLISHED_ASC,
                "published_desc" or "publisheddesc" => SortOrder.PUBLISHED_DESC,
                _ => (SortOrder)(-1)
            };
            if (!Enum.IsDefined(sort))
            {
                problem = Results.ValidationProblem(Problem("sort",
                    "Sort must be newest, oldest, price_asc, price_desc, pages_asc, pages_desc, " +
                    "published_asc or published_desc."));
                return false;
            }
        }

        // A filter the site cannot read is refused, never dropped. Dropping it answered with the
        // whole catalogue, so genreId=1 OR 1=1 looked like a filter that worked.
        bool TryShort(string name, out short? value)
        {
            value = null;
            var raw = q[name].ToString();
            if (string.IsNullOrWhiteSpace(raw)) return true;
            if (!short.TryParse(raw, out var parsed) || parsed <= 0)
            {
                problemLocal = Results.ValidationProblem(Problem(name, $"{name} must be a positive whole number."));
                return false;
            }
            value = parsed;
            return true;
        }

        bool TryGuid(string name, out Guid? value)
        {
            value = null;
            var raw = q[name].ToString();
            if (string.IsNullOrWhiteSpace(raw)) return true;
            if (!Guid.TryParse(raw, out var parsed))
            {
                problemLocal = Results.ValidationProblem(Problem(name, $"{name} must be an id."));
                return false;
            }
            value = parsed;
            return true;
        }

        bool TryDecimal(string name, out decimal? value)
        {
            value = null;
            var raw = q[name].ToString();
            if (string.IsNullOrWhiteSpace(raw)) return true;
            if (!decimal.TryParse(raw, System.Globalization.NumberStyles.Number,
                    System.Globalization.CultureInfo.InvariantCulture, out var parsed))
            {
                problemLocal = Results.ValidationProblem(Problem(name, $"{name} must be a number."));
                return false;
            }
            value = parsed;
            return true;
        }

        ListingCondition? condition = null;
        if (!string.IsNullOrWhiteSpace(q["condition"]))
        {
            if (!Enum.TryParse<ListingCondition>(q["condition"], true, out var parsed))
            {
                problem = Results.ValidationProblem(Problem("condition", "Unknown condition."));
                return false;
            }
            condition = parsed;
        }

        ListingType? listingType = null;
        if (!string.IsNullOrWhiteSpace(q["listingType"]))
        {
            if (!Enum.TryParse<ListingType>(q["listingType"], true, out var parsed))
            {
                problem = Results.ValidationProblem(Problem("listingType", "Unknown listing type."));
                return false;
            }
            listingType = parsed;
        }

        SellerType? sellerType = null;
        if (!string.IsNullOrWhiteSpace(q["sellerType"]))
        {
            if (!Enum.TryParse<SellerType>(q["sellerType"], true, out var parsed))
            {
                problem = Results.ValidationProblem(Problem("sellerType", "Unknown seller type."));
                return false;
            }
            sellerType = parsed;
        }

        var language = q["language"].ToString();
        if (!string.IsNullOrEmpty(language) && !ListingValidator.Languages.Contains(language))
        {
            problem = Results.ValidationProblem(Problem("language", "Unsupported language."));
            return false;
        }

        if (!TryGuid("sellerId", out var sellerId)) { problem = problemLocal; return false; }
        if (!TryShort("genreId", out var genreId)) { problem = problemLocal; return false; }
        if (!TryShort("governorateId", out var governorateId)) { problem = problemLocal; return false; }
        if (!TryShort("districtId", out var districtId)) { problem = problemLocal; return false; }
        if (!TryDecimal("minPrice", out var minPrice)) { problem = problemLocal; return false; }
        if (!TryDecimal("maxPrice", out var maxPrice)) { problem = problemLocal; return false; }
        if (minPrice is not null && maxPrice is not null && minPrice > maxPrice)
        {
            problem = Results.ValidationProblem(Problem("minPrice", "The minimum price is above the maximum."));
            return false;
        }

        query = new ListingQuery
        {
            Text = string.IsNullOrWhiteSpace(q["q"]) ? null : q["q"].ToString(),
            SellerId = sellerId,
            GenreId = genreId,
            GovernorateId = governorateId,
            DistrictId = districtId,
            Language = string.IsNullOrEmpty(language) ? null : language,
            Condition = condition,
            ListingType = listingType,
            SellerType = sellerType,
            MinPrice = minPrice,
            MaxPrice = maxPrice,
            Sort = sort,
            Page = page,
            PageSize = pageSize
        };
        return true;
    }
}

public static class ImageRules
{
    private static readonly Dictionary<string, string> Allowed = new(StringComparer.OrdinalIgnoreCase)
    {
        ["image/jpeg"] = ".jpg",
        ["image/jpg"] = ".jpg",
        ["image/png"] = ".png",
        ["image/webp"] = ".webp"
    };

    public static string? ExtensionFor(string? contentType) =>
        contentType is not null && Allowed.TryGetValue(contentType, out var extension) ? extension : null;
}
