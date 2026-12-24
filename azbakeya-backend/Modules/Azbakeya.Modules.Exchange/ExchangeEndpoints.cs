using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Exchange;

public sealed record CreateProposalRequest(
    Guid TargetListingId, Guid[]? OfferedListingIds, decimal CashDifferenceEgp, int? ExpiresInHours);

public sealed record CounterProposalRequest(Guid[]? OfferedListingIds, decimal CashDifferenceEgp, int? ExpiresInHours);

public sealed record ProposalResponse(
    Guid Id, Guid ConversationId, Guid? ParentProposalId, Guid ProposerId, Guid ReceiverId,
    Guid TargetListingId, decimal CashDifferenceEgp, string Status, DateTimeOffset CreatedAt,
    DateTimeOffset? ExpiresAt, DateTimeOffset? CompletedAt, IReadOnlyList<Guid> OfferedListingIds);

public static class ExchangeEndpoints
{
    private const decimal MaxCashDifference = 1_000_000m;
    private const int DefaultExpiryHours = 72;

    public static IEndpointRouteBuilder MapExchangeEndpoints(this IEndpointRouteBuilder app)
    {
        var exchange = app.MapGroup("/api/exchange").WithTags("Exchange").RequireAuthorization();

        exchange.MapGet("/proposals", async (HttpContext http, IExchangeRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var proposals = await repo.ListForUserAsync(userId, 100, ct);
            var items = new List<ProposalResponse>(proposals.Count);
            foreach (var proposal in proposals)
                items.Add(await ToResponseAsync(proposal, repo, ct));
            return Results.Ok(new { items });
        }).WithName("ListProposals");

        exchange.MapGet("/proposals/{id:guid}", async (Guid id, HttpContext http, IExchangeRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var proposal = await repo.GetAsync(id, ct);
            if (proposal is null || (proposal.ProposerId != userId && proposal.ReceiverId != userId))
                return Results.NotFound();
            return Results.Ok(new { proposal = await ToResponseAsync(proposal, repo, ct) });
        }).WithName("GetProposal");

        exchange.MapPost("/proposals", async (CreateProposalRequest request, HttpContext http,
            IExchangeRepository repo, IListingRepository listings, IChatRepository chat, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            if (request.OfferedListingIds is null || request.OfferedListingIds.Length == 0)
                return Results.ValidationProblem(Problem("offeredListingIds", "Offer at least one of your books."));
            if (request.OfferedListingIds.Distinct().Count() != request.OfferedListingIds.Length)
                return Results.ValidationProblem(Problem("offeredListingIds", "The same book was offered twice."));
            if (Math.Abs(request.CashDifferenceEgp) > MaxCashDifference)
                return Results.ValidationProblem(Problem("cashDifferenceEgp", "The cash difference is too large."));

            var target = await listings.GetByIdAsync(request.TargetListingId, ct);
            if (target is null) return Results.NotFound();
            if (target.SellerId == userId)
                return Results.ValidationProblem(Problem("targetListingId", "You cannot propose an exchange for your own book."));
            if (target.Status != Azbakeya.Domain.Catalog.ListingStatus.ACTIVE) return Results.NotFound();
            if (target.Quantity < 1)
                return Results.Problem("That book is not available for exchange.", statusCode: 409);

            foreach (var offeredId in request.OfferedListingIds)
            {
                var offered = await listings.GetByIdAsync(offeredId, ct);
                if (offered is null)
                    return Results.ValidationProblem(Problem("offeredListingIds", "One of the offered books was not found."));
                if (offered.SellerId != userId)
                    return Results.ValidationProblem(Problem("offeredListingIds", "You can only offer your own books."));
                if (offered.Status != Azbakeya.Domain.Catalog.ListingStatus.ACTIVE || offered.Quantity < 1)
                    return Results.ValidationProblem(Problem("offeredListingIds", "One of the offered books is no longer available."));
                if (offered.Id == target.Id)
                    return Results.ValidationProblem(Problem("offeredListingIds", "You cannot offer the book you are asking for."));
            }

            var conversation = await chat.GetOrCreateConversationAsync(target.Id, userId, target.SellerId, ct);

            var proposal = await repo.CreateAsync(new NewProposal(
                conversation.Id, null, userId, target.SellerId, target.Id, request.CashDifferenceEgp,
                DateTimeOffset.UtcNow.AddHours(request.ExpiresInHours is > 0 and <= 720
                    ? request.ExpiresInHours!.Value
                    : DefaultExpiryHours)), request.OfferedListingIds, ct);

            return Results.Created($"/api/exchange/proposals/{proposal.Id}",
                new { proposal = await ToResponseAsync(proposal, repo, ct) });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("CreateProposal");

        exchange.MapPost("/proposals/{id:guid}/counter", async (Guid id, CounterProposalRequest request, HttpContext http,
            IExchangeRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var parent = await repo.GetAsync(id, ct);
            if (parent is null || (parent.ProposerId != userId && parent.ReceiverId != userId))
                return Results.NotFound();
            if (parent.ReceiverId != userId)
                return Results.Problem("Only the receiver can counter this proposal.", statusCode: 403);
            if (parent.Status != "PENDING")
                return Results.Problem("Only a pending proposal can be countered.", statusCode: 409);

            if (request.OfferedListingIds is null || request.OfferedListingIds.Length == 0)
                return Results.ValidationProblem(Problem("offeredListingIds", "Offer at least one of your books."));
            if (Math.Abs(request.CashDifferenceEgp) > MaxCashDifference)
                return Results.ValidationProblem(Problem("cashDifferenceEgp", "The cash difference is too large."));

            foreach (var offeredId in request.OfferedListingIds)
            {
                var offered = await listings.GetByIdAsync(offeredId, ct);
                if (offered is null || offered.SellerId != userId)
                    return Results.ValidationProblem(Problem("offeredListingIds", "You can only offer your own books."));
                if (offered.Status != Azbakeya.Domain.Catalog.ListingStatus.ACTIVE || offered.Quantity < 1)
                    return Results.ValidationProblem(Problem("offeredListingIds", "One of the offered books is no longer available."));
            }

            var (changed, error, _) = await repo.TransitionAsync(id, userId, "counter", DateTimeOffset.UtcNow, ct);
            if (!changed) return Results.Problem(error, statusCode: 409);

            var counter = await repo.CreateAsync(new NewProposal(
                parent.ConversationId, parent.Id, parent.ReceiverId, parent.ProposerId, parent.TargetListingId,
                request.CashDifferenceEgp,
                DateTimeOffset.UtcNow.AddHours(request.ExpiresInHours is > 0 and <= 720
                    ? request.ExpiresInHours!.Value
                    : DefaultExpiryHours)), request.OfferedListingIds, ct);

            return Results.Created($"/api/exchange/proposals/{counter.Id}",
                new { proposal = await ToResponseAsync(counter, repo, ct) });
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("CounterProposal");

        exchange.MapPost("/proposals/{id:guid}/accept", async (Guid id, HttpContext http,
            IExchangeRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var existing = await repo.GetAsync(id, ct);
            if (existing is null || (existing.ProposerId != userId && existing.ReceiverId != userId))
                return Results.NotFound();

            var (outcome, proposal) = await repo.AcceptAsync(id, userId, DateTimeOffset.UtcNow, ct);
            return outcome switch
            {
                AcceptOutcome.Accepted => Results.Ok(new { proposal = await ToResponseAsync(proposal!, repo, ct) }),
                AcceptOutcome.NotFound => Results.NotFound(),
                AcceptOutcome.NotReceiver => Results.Problem("Only the receiver can accept this proposal.", statusCode: 403),
                AcceptOutcome.ListingNotOwned => Results.Problem("That book no longer belongs to you.", statusCode: 403),
                AcceptOutcome.NotPending => Results.Problem("This proposal is no longer pending.", statusCode: 409),
                AcceptOutcome.Expired => Results.Problem("This proposal has expired.", statusCode: 409),
                AcceptOutcome.TargetUnavailable => Results.Problem("The book you are giving away is no longer available.", statusCode: 409),
                AcceptOutcome.OfferedUnavailable => Results.Problem("One of the offered books is no longer available.", statusCode: 409),
                AcceptOutcome.AlreadyCommitted =>
                    Results.Problem("One of these books is already committed to another exchange.", statusCode: 409),
                _ => Results.Problem("The proposal could not be accepted.", statusCode: 409)
            };
        }).RequireAuthorization(Policies.VerifiedEmail).WithName("AcceptProposal");

        foreach (var action in new[] { "decline", "cancel", "complete" })
        {
            var actionName = action;
            exchange.MapPost($"/proposals/{{id:guid}}/{actionName}", async (Guid id, HttpContext http,
                IExchangeRepository repo, CancellationToken ct) =>
            {
                if (UserId(http) is not { } userId) return Results.Unauthorized();

                var existing = await repo.GetAsync(id, ct);
                if (existing is null || (existing.ProposerId != userId && existing.ReceiverId != userId))
                    return Results.NotFound();

                var (changed, error, proposal) = await repo.TransitionAsync(id, userId, actionName, DateTimeOffset.UtcNow, ct);
                if (!changed) return Results.Problem(error, statusCode: 409);
                return Results.Ok(new { proposal = await ToResponseAsync(proposal!, repo, ct) });
            }).RequireAuthorization(Policies.VerifiedEmail).WithName($"Proposal_{actionName}");
        }

        return app;
    }

    private static async Task<ProposalResponse> ToResponseAsync(ProposalRecord proposal, IExchangeRepository repo,
        CancellationToken ct)
    {
        var items = await repo.GetItemsAsync(proposal.Id, ct);
        return new ProposalResponse(proposal.Id, proposal.ConversationId, proposal.ParentProposalId,
            proposal.ProposerId, proposal.ReceiverId, proposal.TargetListingId, proposal.CashDifferenceEgp,
            proposal.Status, proposal.CreatedAt, proposal.ExpiresAt, proposal.CompletedAt,
            items.Select(i => i.OfferedListingId).ToList());
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
