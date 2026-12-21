using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Catalog;

public sealed record StartConversationRequest(Guid ListingId);
public sealed record SendMessageRequest(string? Body);
public sealed record MessageResponse(
    Guid Id, Guid ConversationId, Guid SenderId, string MessageType, string? Body,
    DateTimeOffset? ReadAt, DateTimeOffset CreatedAt);
public sealed record ConversationResponse(
    Guid Id, Guid ListingId, string ListingTitle, Guid CounterpartId, string? CounterpartName,
    int Unread, DateTimeOffset LastMessageAt);

public static class EngagementEndpoints
{
    private const int MaxMessageLength = 2000;

    public static IEndpointRouteBuilder MapEngagementEndpoints(this IEndpointRouteBuilder app)
    {
        MapFavorites(app);
        MapChat(app);
        return app;
    }

    private static void MapFavorites(IEndpointRouteBuilder app)
    {
        var favorites = app.MapGroup("/api/favorites").WithTags("Favorites").RequireAuthorization();

        favorites.MapGet("", async (HttpContext http, IFavoriteRepository repo, int? page, int? pageSize, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var p = Math.Max(page ?? 1, 1);
            var size = Math.Clamp(pageSize ?? 20, 1, 60);
            var result = await repo.ListAsync(userId, p, size, ct);
            return Results.Ok(PagedResponse<ListingResponse>.From(
                result.Items.Select(l => ListingMapper.ToResponse(l, Array.Empty<ListingPhoto>())).ToList(),
                p, size, result.Total));
        }).WithName("ListFavorites");

        favorites.MapPut("/{listingId:guid}", async (Guid listingId, HttpContext http, IFavoriteRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            if (!await repo.ListingExistsAsync(listingId, ct)) return Results.NotFound();
            var added = await repo.AddAsync(userId, listingId, ct);
            return added ? Results.NoContent() : Results.Ok(new { alreadyFavorite = true });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("AddFavorite");

        favorites.MapDelete("/{listingId:guid}", async (Guid listingId, HttpContext http, IFavoriteRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            return await repo.RemoveAsync(userId, listingId, ct) ? Results.NoContent() : Results.NotFound();
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("RemoveFavorite");
    }

    private static void MapChat(IEndpointRouteBuilder app)
    {
        var chat = app.MapGroup("/api/chat").WithTags("Chat").RequireAuthorization();

        chat.MapGet("/conversations", async (HttpContext http, IChatRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var items = await repo.ListConversationsAsync(userId, ct);
            return Results.Ok(new
            {
                items = items.Select(c => new ConversationResponse(
                    c.Id, c.ListingId, c.ListingTitle, c.CounterpartId, c.CounterpartName, c.Unread, c.LastMessageAt))
            });
        }).WithName("ListConversations");

        // What the nav badge asks for, on a timer. Two numbers rather than the whole list: the badge
        // only needs the count, and this is the one chat route a page polls.
        chat.MapGet("/unread", async (HttpContext http, IChatRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();
            var unread = await repo.GetUnreadAsync(userId, ct);
            return Results.Ok(new { conversations = unread.Conversations, messages = unread.Messages });
        }).WithName("UnreadMessages");

        chat.MapPost("/conversations", async (StartConversationRequest request, HttpContext http,
            IChatRepository repo, IListingRepository listings, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var listing = await listings.GetByIdAsync(request.ListingId, ct);
            if (listing is null) return Results.NotFound();
            if (listing.SellerId == userId)
                return Results.Problem("You cannot open a conversation about your own listing.", statusCode: 400);

            var conversation = await repo.GetOrCreateConversationAsync(listing.Id, userId, listing.SellerId, ct);
            return Results.Ok(new { conversationId = conversation.Id });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("StartConversation");

        chat.MapGet("/conversations/{id:guid}/messages", async (Guid id, HttpContext http, IChatRepository repo,
            DateTimeOffset? before, int? limit, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var conversation = await repo.GetConversationAsync(id, ct);
            if (conversation is null) return Results.NotFound();
            if (conversation.BuyerId != userId && conversation.SellerId != userId)
                return Results.Problem("You are not part of this conversation.", statusCode: 403);

            var take = Math.Clamp(limit ?? 50, 1, 100);
            var messages = await repo.GetMessagesAsync(id, before, take, ct);
            return Results.Ok(new
            {
                items = messages.Select(m => new MessageResponse(
                    m.Id, m.ConversationId, m.SenderId, m.MessageType, m.Body, m.ReadAt, m.CreatedAt))
            });
        }).WithName("GetMessages");

        chat.MapPost("/conversations/{id:guid}/messages", async (Guid id, SendMessageRequest request, HttpContext http,
            IChatRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var body = request.Body?.Trim();
            if (string.IsNullOrEmpty(body)) return Results.ValidationProblem(Problem("body", "Write a message first."));
            if (body.Length > MaxMessageLength)
                return Results.ValidationProblem(Problem("body", $"Keep messages under {MaxMessageLength} characters."));

            var conversation = await repo.GetConversationAsync(id, ct);
            if (conversation is null) return Results.NotFound();
            if (conversation.BuyerId != userId && conversation.SellerId != userId)
                return Results.Problem("You are not part of this conversation.", statusCode: 403);

            var recipientId = conversation.BuyerId == userId ? conversation.SellerId : conversation.BuyerId;
            var message = await repo.AddMessageAsync(id, userId, recipientId, body, ct);

            return Results.Created($"/api/chat/conversations/{id}/messages",
                new MessageResponse(message.Id, message.ConversationId, message.SenderId, message.MessageType,
                    message.Body, message.ReadAt, message.CreatedAt));
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("SendMessage");

        chat.MapPost("/conversations/{id:guid}/read", async (Guid id, HttpContext http, IChatRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var conversation = await repo.GetConversationAsync(id, ct);
            if (conversation is null) return Results.NotFound();
            if (conversation.BuyerId != userId && conversation.SellerId != userId)
                return Results.Problem("You are not part of this conversation.", statusCode: 403);

            await repo.MarkReadAsync(id, userId, ct);
            return Results.NoContent();
        }).WithName("MarkConversationRead");
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
