using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// The buyer's half of the marketplace: reserve a copy, and let it go again.
///
/// Every one of these answers with the listing as it now stands, hold included, so the page the
/// person is looking at can redraw itself from the answer instead of guessing. The rules that
/// matter (who may reserve, how many holds, what ends a hold) are in the repository, inside the
/// transaction; this file is the HTTP shape around them.
/// </summary>
public static class ReservationEndpoints
{
    public static IEndpointRouteBuilder MapReservationEndpoints(this IEndpointRouteBuilder app)
    {
        var catalog = app.MapGroup("/api").WithTags("Reservations");

        // The caller's own live holds. Two things read it: the reserve button, which says "2 of 2"
        // before the click rather than refusing after it, and the holder's countdown.
        catalog.MapGet("/reservations/mine", async (HttpContext http, IReservationRepository repo,
            CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var holds = await repo.ListLiveForBuyerAsync(userId, ct);
            return Results.Ok(new
            {
                items = holds.Select(ReservationResponse.From).ToList(),
                count = holds.Count,
                cap = ReservationRules.MaxLivePerBuyer
            });
        }).RequireAuthorization().WithName("MyReservations");

        // Both sides of this person's holds, for the reservations page: the books they are holding and
        // the books of theirs somebody is holding. The number the menu shows is the second list's
        // length, and it is here rather than in the notifications payload so the badge means holds and
        // nothing else.
        catalog.MapGet("/reservations", async (HttpContext http, IReservationRepository repo,
            CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var (held, waiting) = await repo.ListForPersonAsync(userId, ct);
            return Results.Ok(new
            {
                held = held.Select(ReservationOnBookResponse.From).ToList(),
                waiting = waiting.Select(ReservationOnBookResponse.From).ToList(),
                waitingCount = waiting.Count
            });
        }).RequireAuthorization().WithName("Reservations");

        // The menu's number on its own, so a page load does not fetch two lists to print one digit.
        catalog.MapGet("/reservations/count", async (HttpContext http, IReservationRepository repo,
            CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            return Results.Ok(new { waiting = await repo.CountWaitingAsync(userId, ct) });
        }).RequireAuthorization().WithName("ReservationsCount");

        catalog.MapPost("/listings/{id:guid}/reservation", async (Guid id, HttpContext http,
            IReservationRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();

            var (outcome, reservation) = await repo.ReserveAsync(id, userId, ct);
            switch (outcome)
            {
                case ReserveOutcome.NotFound:
                    return Results.NotFound();
                case ReserveOutcome.OwnListing:
                    return Results.Problem("This is your own listing.", statusCode: 400);
                case ReserveOutcome.NotAvailable:
                    return Results.Problem("This book is not on sale any more.", statusCode: 409);
                case ReserveOutcome.NotSingleCopy:
                    return Results.Problem(
                        "Only a single copy can be reserved. For a shop with stock, contact the seller.",
                        statusCode: 409);
                case ReserveOutcome.CapReached:
                    return Results.Problem(
                        $"You are already holding {ReservationRules.MaxLivePerBuyer} books. " +
                        "Let one go before reserving another.", statusCode: 409);
                case ReserveOutcome.AlreadyHeld:
                    return Results.Problem("Someone reserved this book a moment before you.", statusCode: 409);
            }

            var listing = await listings.GetByIdAsync(id, ct);
            return Results.Created($"/api/listings/{id}/reservation", new
            {
                reservation = ReservationResponse.From(reservation!),
                listing = listing is null
                    ? null
                    : ListingMapper.ToResponse(listing, await listings.GetPhotosAsync(id, ct),
                        HoldMapper.For(await repo.GetLiveHoldAsync(id, ct), userId, listing.SellerId))
            });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write")
          .WithName("ReserveListing");

        catalog.MapDelete("/listings/{id:guid}/reservation", async (Guid id, HttpContext http,
            IReservationRepository repo, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var outcome = await repo.CancelAsync(id, userId, ct);
            return outcome == ReservationExit.Done ? Results.NoContent() : Results.NotFound();
        }).RequireAuthorization().RequireRateLimiting("member-write").WithName("CancelReservation");

        catalog.MapPost("/listings/{id:guid}/reservation/confirm", async (Guid id, HttpContext http,
            IReservationRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var outcome = await repo.ConfirmAsync(id, userId, ct);
            if (outcome == ReservationExit.NotFound) return Results.NotFound();
            if (outcome == ReservationExit.NoLiveHold)
                return Results.Problem("Nobody is holding this book.", statusCode: 409);
            return Results.Ok(new
            {
                listing = await CurrentAsync(id, userId, repo, listings, ct)
            });
        }).RequireAuthorization().RequireRateLimiting("member-write").WithName("ConfirmReservation");

        catalog.MapPost("/listings/{id:guid}/reservation/release", async (Guid id, HttpContext http,
            IReservationRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } userId) return Results.Unauthorized();
            var outcome = await repo.ReleaseAsync(id, userId, ct);
            if (outcome == ReservationExit.NotFound) return Results.NotFound();
            if (outcome == ReservationExit.NoLiveHold)
                return Results.Problem("Nobody is holding this book.", statusCode: 409);
            return Results.Ok(new
            {
                listing = await CurrentAsync(id, userId, repo, listings, ct)
            });
        }).RequireAuthorization().RequireRateLimiting("member-write").WithName("ReleaseReservation");

        return app;
    }

    private static async Task<ListingResponse?> CurrentAsync(Guid id, Guid viewerId, IReservationRepository repo,
        IListingRepository listings, CancellationToken ct)
    {
        var listing = await listings.GetByIdAsync(id, ct);
        if (listing is null) return null;
        return ListingMapper.ToResponse(listing, await listings.GetPhotosAsync(id, ct),
            HoldMapper.For(await repo.GetLiveHoldAsync(id, ct), viewerId, listing.SellerId));
    }

    private static Guid? CurrentUserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}

/// <summary>One reservation row as the site reads it.</summary>
public sealed record ReservationResponse(
    Guid Id, Guid ListingId, Guid BuyerId, string Status, DateTimeOffset CreatedAt,
    DateTimeOffset ExpiresAt, DateTimeOffset? EndedAt)
{
    public static ReservationResponse From(ReservationRecord record) => new(
        record.Id, record.ListingId, record.BuyerId, record.Status, record.CreatedAt,
        record.ExpiresAt, record.EndedAt);
}

public sealed record ReservationOnBookResponse(
    Guid ListingId, string ListingTitle, string CounterpartName,
    DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt)
{
    public static ReservationOnBookResponse From(ReservationOnBook row) => new(
        row.ListingId, row.ListingTitle, row.CounterpartName, row.CreatedAt, row.ExpiresAt);
}
