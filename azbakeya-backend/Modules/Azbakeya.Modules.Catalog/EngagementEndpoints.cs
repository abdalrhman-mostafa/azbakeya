using System.Security.Claims;
using System.Text.Json;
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

/// <summary>One book a request names, as the thread renders it: a row that links to the book.</summary>
public sealed record RequestBook(string Id, string Title, string? Price, string Url);

/// <summary>
/// A request for several books at once. The books are grouped by seller on the server, because that
/// is the only thing that decides how many threads it becomes.
/// </summary>
public sealed record StartRequestRequest(List<Guid>? ListingIds, string? Locale);

/// <summary>A book that was in the request and is not in the thread, and why.</summary>
public sealed record RequestSkip(Guid ListingId, string Reason);

/// <summary>One thread that was opened or found, and how many of the books went into it.</summary>
public sealed record RequestThread(Guid SellerId, Guid ConversationId, int Books);
public sealed record MessageResponse(
    Guid Id, Guid ConversationId, Guid SenderId, string MessageType, string? Body,
    DateTimeOffset? ReadAt, DateTimeOffset CreatedAt,
    /// <summary>The books a request names, when this message is a request; null otherwise.</summary>
    IReadOnlyList<RequestBook>? Books = null);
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
    /// <summary>The books a stored request names, read back from its payload.</summary>
    private static IReadOnlyList<RequestBook> BooksOf(string payload)
    {
        try
        {
            var parsed = JsonSerializer.Deserialize<RequestPayload>(payload, PayloadOptions);
            return parsed?.Books ?? new List<RequestBook>();
        }
        catch
        {
            // A payload that cannot be read is a request with no book list, not a failed page.
            return Array.Empty<RequestBook>();
        }
    }

    private static readonly JsonSerializerOptions PayloadOptions = new(JsonSerializerDefaults.Web);

    private sealed record RequestPayload(List<RequestBook>? Books);



    /// <summary>The price as it is shown on the book's own page, or nothing when there is none.</summary>
    private static string? PriceOf(Listing listing) =>
        listing.PriceEgp is { } amount ? $"{amount:0.##} EGP" : null;

    /// <summary>The link a seller can open from the message: the book's own page.</summary>
    private static string BookUrl(Guid id) => $"https://azbakeya.com/en/books/{id}";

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

        // A request for several books at once, one thread per seller.
        //
        // The request is a message inside a thread that already exists between the two people - the
        // same direct thread the seller can answer in - not a request row with its own life. That is
        // what survives a seller reply and a book that is taken in the meantime: the books are
        // written into the message, each with its link, and the thread carries on like any other.
        //
        // The same doors as any message: a verified address, the member-write limiter, no self, and a
        // block stops it. A book that is not on sale right now is not requested; it comes back in the
        // answer as skipped, with the reason, so the page can say so instead of quietly dropping it.
        chat.MapPost("/requests", async (StartRequestRequest request, HttpContext http,
            IChatRepository repo, IListingRepository listings, INotices notices, IConfiguration config,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var wanted = (request.ListingIds ?? new List<Guid>())
                .Where(id => id != Guid.Empty)
                .Distinct()
                .Take(RequestList.MaxBooks)
                .ToList();
            if (wanted.Count == 0) return Results.ValidationProblem(Problem("listingIds", "Choose at least one book."));

            var skipped = new List<RequestSkip>();
            var bySeller = new Dictionary<Guid, List<Listing>>();

            foreach (var id in wanted)
            {
                var listing = await listings.GetByIdAsync(id, ct);
                if (listing is null || listing.Status != ListingStatus.ACTIVE)
                {
                    skipped.Add(new RequestSkip(id, "gone"));
                    continue;
                }
                if (listing.SellerId == userId)
                {
                    skipped.Add(new RequestSkip(id, "own"));
                    continue;
                }
                if (await repo.IsBlockedAsync(userId, listing.SellerId, ct))
                {
                    skipped.Add(new RequestSkip(id, "blocked"));
                    continue;
                }

                if (!bySeller.TryGetValue(listing.SellerId, out var books))
                    bySeller[listing.SellerId] = books = new List<Listing>();
                books.Add(listing);
            }

            // Two ceilings, counted from the messages themselves, the same ones a single message
            // answers to: a request is a message and does not get a budget of its own.
            var day = DateTimeOffset.UtcNow.AddHours(-24);
            var perDay = MessagesPerDay(config);
            if (await repo.CountSentSinceAsync(userId, null, day, ct) >= perDay)
                return RateLimited($"You have sent {perDay} messages in the last day. Try again tomorrow.");

            var threads = new List<RequestThread>();
            foreach (var (sellerId, books) in bySeller)
            {
                var conversation = await repo.GetOrCreateDirectConversationAsync(userId, sellerId, ct);
                var body = RequestList.Format(
                    books.Select(b => new RequestList.Line(b.Title, PriceOf(b), BookUrl(b.Id))).ToList(),
                    request.Locale);

                // The same books as data, for the buyer's own list of what they have asked for. The
                // body stays what both sides read; this is not a second store, it is the same message.
                var payload = JsonSerializer.Serialize(new
                {
                    books = books.Select(b => new { id = b.Id, title = b.Title, price = PriceOf(b), url = BookUrl(b.Id) })
                });

                var message = await repo.AddMessageAsync(conversation.Id, userId, sellerId, body, ct, payload);

                try
                {
                    if (await repo.CountUnreadInConversationAsync(conversation.Id, sellerId, ct) == 1)
                        await notices.NewMessageAsync(sellerId, message.Id, null, ct);
                }
                catch { /* a notice never fails the request it describes */ }

                threads.Add(new RequestThread(sellerId, conversation.Id, books.Count));
            }

            return Results.Ok(new { threads, skipped });
        }).RequireAuthorization(Policies.VerifiedEmail)
          .RequireRateLimiting("member-write")
          .WithName("StartRequest");

        // Everything this buyer has asked for, newest first: the thread it opened, the shop, when it
        // went, the books it named, and what that shop said last. The answer lives in the thread, so
        // every row links to one.
        chat.MapGet("/requests", async (HttpContext http, IChatRepository repo, int? limit,
            CancellationToken ct) =>
        {
            if (UserId(http) is not { } userId) return Results.Unauthorized();

            var take = Math.Clamp(limit ?? 50, 1, 100);
            var sent = await repo.ListSentRequestsAsync(userId, take, ct);

            return Results.Ok(new
            {
                requests = sent.Select(item => new
                {
                    messageId = item.MessageId,
                    conversationId = item.ConversationId,
                    sellerId = item.SellerId,
                    sellerName = item.SellerName,
                    sentAt = item.SentAt,
                    books = BooksOf(item.Payload),
                    lastMessage = item.LastMessage,
                    lastMessageAt = item.LastMessageAt,
                    lastFromSeller = item.LastSenderId is { } sender && sender == item.SellerId
                })
            });
        }).RequireAuthorization().WithName("SentRequests");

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
                    m.Id, m.ConversationId, m.SenderId, m.MessageType, m.Body, m.ReadAt, m.CreatedAt,
                    m.Payload is null ? null : BooksOf(m.Payload)))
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
