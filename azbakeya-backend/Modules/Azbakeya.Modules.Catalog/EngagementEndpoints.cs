using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;

namespace Azbakeya.Modules.Catalog;

public sealed record StartConversationRequest(Guid ListingId);

/// <summary>A direct thread: who the caller wants to write to, with no listing behind it.</summary>
public sealed record StartDirectConversationRequest(Guid UserId);
public sealed record SendMessageRequest(string? Body);
public sealed record MessageResponse(
    Guid Id, Guid ConversationId, Guid SenderId, string MessageType, string? Body,
    DateTimeOffset? ReadAt, DateTimeOffset CreatedAt);
/// <summary>
/// A thread in the inbox. `ListingId` and `ListingTitle` are null for a direct thread, which is one
/// that has no book behind it.
/// </summary>
public sealed record ConversationResponse(
    Guid Id, Guid? ListingId, string? ListingTitle, Guid CounterpartId, string? CounterpartName,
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

    /// <summary>
    /// How much one account may say in a day, and how much of it to one person. Configuration, so a
    /// test can set them to two and see the refusal, and so the numbers can be raised later without
    /// a code change.
    /// </summary>
    private static int MessagesPerDay(IConfiguration config) =>
        Math.Max(config.GetValue("Chat:Limits:MessagesPerDay", 200), 1);

    private static int MessagesPerPersonPerDay(IConfiguration config) =>
        Math.Max(config.GetValue("Chat:Limits:MessagesPerPersonPerDay", 30), 1);

    private static IResult RateLimited(string detail) =>
        Results.Problem(detail, statusCode: StatusCodes.Status429TooManyRequests);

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
            if (listing is null || listing.Status != ListingStatus.ACTIVE) return Results.NotFound();
            if (listing.SellerId == userId)
                return Results.Problem("You cannot open a conversation about your own listing.", statusCode: 400);

            // A block stops a thread before it starts, in both directions, so blocking somebody
            // cannot be used to open a thread with them either.
            if (await repo.IsBlockedAsync(userId, listing.SellerId, ct))
                return Results.Problem("You cannot start a conversation with this person.", statusCode: 403);

            var conversation = await repo.GetOrCreateConversationAsync(listing.Id, userId, listing.SellerId, ct);
            return Results.Ok(new { conversationId = conversation.Id });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("StartConversation");

        // A thread that is not about a book: a shop or an admin writing to a person, or a reader
        // writing to a shop, before anything is listed. Same rules as the listing thread - a verified
        // email, the member-write limiter, no self, and a block stops it in both directions - and one
        // thread per pair, whichever side started it.
        chat.MapPost("/conversations/direct", async (StartDirectConversationRequest request, HttpContext http,
            IChatRepository repo, IUserRepository users, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            if (request.UserId == Guid.Empty) return Results.ValidationProblem(Problem("userId", "Choose who to write to."));
            if (request.UserId == userId)
                return Results.Problem("You cannot open a conversation with yourself.", statusCode: 400);

            var recipient = await users.FindByIdAsync(request.UserId, ct);
            if (recipient is null) return Results.NotFound();

            if (await repo.IsBlockedAsync(userId, request.UserId, ct))
                return Results.Problem("You cannot start a conversation with this person.", statusCode: 403);

            var conversation = await repo.GetOrCreateDirectConversationAsync(userId, request.UserId, ct);
            return Results.Ok(new { conversationId = conversation.Id });
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("StartDirectConversation");

        chat.MapGet("/conversations/{id:guid}/messages", async (Guid id, HttpContext http, IChatRepository repo,
            DateTimeOffset? before, int? limit, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var conversation = await repo.GetConversationAsync(id, ct);
            if (conversation is null || (conversation.BuyerId != userId && conversation.SellerId != userId))
                return Results.NotFound();

            var take = Math.Clamp(limit ?? 50, 1, 100);
            var messages = await repo.GetMessagesAsync(id, before, take, ct);
            return Results.Ok(new
            {
                items = messages.Select(m => new MessageResponse(
                    m.Id, m.ConversationId, m.SenderId, m.MessageType, m.Body, m.ReadAt, m.CreatedAt))
            });
        }).WithName("GetMessages");

        chat.MapPost("/conversations/{id:guid}/messages", async (Guid id, SendMessageRequest request, HttpContext http,
            IChatRepository repo, IListingRepository listings, INotices notices, IConfiguration config, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var body = request.Body?.Trim();
            if (string.IsNullOrEmpty(body)) return Results.ValidationProblem(Problem("body", "Write a message first."));
            if (body.Length > MaxMessageLength)
                return Results.ValidationProblem(Problem("body", $"Keep messages under {MaxMessageLength} characters."));

            var conversation = await repo.GetConversationAsync(id, ct);
            if (conversation is null || (conversation.BuyerId != userId && conversation.SellerId != userId))
                return Results.NotFound();

            var recipientId = conversation.BuyerId == userId ? conversation.SellerId : conversation.BuyerId;

            if (await repo.IsBlockedAsync(userId, recipientId, ct))
                return Results.Problem("You cannot message this person.", statusCode: 403);

            // Two ceilings, counted from the messages themselves. The first stops one account from
            // becoming a spam channel; the second stops it from leaning on one person.
            var day = DateTimeOffset.UtcNow.AddHours(-24);
            var perDay = MessagesPerDay(config);
            var perPerson = MessagesPerPersonPerDay(config);

            var toEveryone = await repo.CountSentSinceAsync(userId, null, day, ct);
            if (toEveryone >= perDay)
                return RateLimited($"You have sent {perDay} messages in the last day. Try again tomorrow.");

            var toThisPerson = await repo.CountSentSinceAsync(userId, recipientId, day, ct);
            if (toThisPerson >= perPerson)
                return RateLimited($"You have sent {perPerson} messages to this person in the last day.");

            var message = await repo.AddMessageAsync(id, userId, recipientId, body, ct);

            // One notice per thread, not one per message: the recipient hears about the first
            // unread message and then nothing until they open the conversation.
            try
            {
                if (await repo.CountUnreadInConversationAsync(id, recipientId, ct) == 1)
                {
                    var listingTitle = conversation.ListingId is { } listingId
                        ? (await listings.GetByIdAsync(listingId, ct))?.Title
                        : null;
                    await notices.NewMessageAsync(recipientId, message.Id, listingTitle, ct);
                }
            }
            catch { /* a notice never fails the message it describes */ }

            return Results.Created($"/api/chat/conversations/{id}/messages",
                new MessageResponse(message.Id, message.ConversationId, message.SenderId, message.MessageType,
                    message.Body, message.ReadAt, message.CreatedAt));
        }).RequireAuthorization(Policies.VerifiedEmail).RequireRateLimiting("member-write").WithName("SendMessage");

        chat.MapPost("/conversations/{id:guid}/read", async (Guid id, HttpContext http, IChatRepository repo, CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var conversation = await repo.GetConversationAsync(id, ct);
            if (conversation is null || (conversation.BuyerId != userId && conversation.SellerId != userId))
                return Results.NotFound();

            await repo.MarkReadAsync(id, userId, ct);
            return Results.NoContent();
        }).WithName("MarkConversationRead");
    }

    private static Guid? UserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
