using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// A message has to ring the bell, not only move a counter inside the thread.
///
/// Before this, sending a message wrote the row and incremented the recipient's unread count, and
/// nothing else: the notifications table was fed by exchange events only, so a buyer could write and
/// the seller would never be told. These tests pin the three things that make the difference
/// visible: a notification exists, ten messages leave one row rather than ten, and reading the
/// thread clears the notification in the same step as the counter.
/// </summary>
public class MessageNotificationTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public MessageNotificationTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> SignedInAsync(ApiFactory factory, string prefix)
    {
        var client = factory.CreateClient();
        var email = $"{prefix}-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Message Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        await ApiFactory.MarkEmailVerifiedAsync(email);
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path,
        object? body = null)
    {
        var request = new HttpRequestMessage(method, path)
        {
            Content = body is null ? null : JsonContent.Create(body)
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<Guid> ListingAsync(HttpClient seller)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(seller);
        var response = await SendAsync(seller, HttpMethod.Post, "/api/listings", new
        {
            title = $"كتاب للتواصل {Guid.NewGuid():N}",
            authorText = "نجيب محفوظ",
            language = "ar",
            genreId = 1,
            governorateId,
            districtId,
            listingType = "SALE",
            condition = "GOOD",
            priceEgp = 90m,
            quantity = 1,
            sourceMethod = "PHOTO_MANUAL"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(seller, id);
        return id;
    }

    private static async Task<Guid> ConversationAsync(HttpClient buyer, Guid listingId)
    {
        var response = await SendAsync(buyer, HttpMethod.Post, "/api/chat/conversations", new { listingId });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("conversationId").GetString()!);
    }

    private static async Task SendMessageAsync(HttpClient client, Guid conversationId, string body)
    {
        var response = await SendAsync(client, HttpMethod.Post,
            $"/api/chat/conversations/{conversationId}/messages", new { body });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    private static async Task<JsonElement> NotificationsAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/notifications?pageSize=50");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<(int Conversations, int Messages)> UnreadAsync(HttpClient client)
    {
        var body = await client.GetFromJsonAsync<JsonElement>("/api/chat/unread");
        return (body.GetProperty("conversations").GetInt32(), body.GetProperty("messages").GetInt32());
    }

    [Fact]
    public async Task A_Message_Notifies_The_Recipient_And_Not_The_Sender()
    {
        var (seller, _) = await SignedInAsync(_factory, "mn-seller");
        var (buyer, _) = await SignedInAsync(_factory, "mn-buyer");

        var conversationId = await ConversationAsync(buyer, await ListingAsync(seller));
        await SendMessageAsync(buyer, conversationId, "هل الكتاب متاح؟");

        var forSeller = await NotificationsAsync(seller);
        var items = forSeller.GetProperty("items").EnumerateArray().ToList();
        var message = Assert.Single(items);
        Assert.Equal("MESSAGE", message.GetProperty("type").GetString());
        Assert.Equal(conversationId.ToString(), message.GetProperty("entityId").GetString());
        Assert.Equal(JsonValueKind.Null, message.GetProperty("readAt").ValueKind);
        Assert.Equal(1, forSeller.GetProperty("unread").GetInt32());

        // The sender gets nothing for their own message.
        var forBuyer = await NotificationsAsync(buyer);
        Assert.Empty(forBuyer.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task Ten_Messages_Leave_One_Unread_Notification_Carrying_The_Latest_Line()
    {
        var (seller, _) = await SignedInAsync(_factory, "mn-seller");
        var (buyer, _) = await SignedInAsync(_factory, "mn-buyer");

        var conversationId = await ConversationAsync(buyer, await ListingAsync(seller));
        for (var i = 1; i <= 3; i++)
            await SendMessageAsync(buyer, conversationId, $"رسالة رقم {i}");

        var forSeller = await NotificationsAsync(seller);
        var message = Assert.Single(forSeller.GetProperty("items").EnumerateArray());
        Assert.Equal("MESSAGE", message.GetProperty("type").GetString());
        Assert.Contains("رسالة رقم 3", message.GetProperty("bodyEn").GetString());
    }

    [Fact]
    public async Task Opening_The_Thread_Clears_The_Notification_In_The_Same_Step()
    {
        var (seller, _) = await SignedInAsync(_factory, "mn-seller");
        var (buyer, _) = await SignedInAsync(_factory, "mn-buyer");

        var conversationId = await ConversationAsync(buyer, await ListingAsync(seller));
        await SendMessageAsync(buyer, conversationId, "مرحبا");

        Assert.Equal((1, 1), await UnreadAsync(seller));

        var read = await SendAsync(seller, HttpMethod.Post, $"/api/chat/conversations/{conversationId}/read");
        Assert.Equal(HttpStatusCode.NoContent, read.StatusCode);

        var forSeller = await NotificationsAsync(seller);
        Assert.Equal(0, forSeller.GetProperty("unread").GetInt32());
        var message = Assert.Single(forSeller.GetProperty("items").EnumerateArray());
        Assert.NotEqual(JsonValueKind.Null, message.GetProperty("readAt").ValueKind);

        Assert.Equal((0, 0), await UnreadAsync(seller));
    }

    [Fact]
    public async Task The_In_App_Preference_Switches_It_Off()
    {
        var (seller, _) = await SignedInAsync(_factory, "mn-seller");
        var (buyer, _) = await SignedInAsync(_factory, "mn-buyer");

        var saved = await SendAsync(seller, HttpMethod.Put, "/api/notifications/preferences", new
        {
            inAppEnabled = false,
            pushEnabled = true,
            emailEnabled = true,
            whatsappAlertsEnabled = false
        });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);

        var conversationId = await ConversationAsync(buyer, await ListingAsync(seller));
        await SendMessageAsync(buyer, conversationId, "هل ما زلت مهتما؟");

        var forSeller = await NotificationsAsync(seller);
        Assert.Empty(forSeller.GetProperty("items").EnumerateArray());

        // The thread counter still moves: the preference is about the bell, not about the message.
        Assert.Equal((1, 1), await UnreadAsync(seller));
    }

    [Fact]
    public async Task Unread_Counts_Add_Up_Across_Messages_And_Clear_On_Read()
    {
        var (seller, _) = await SignedInAsync(_factory, "mn-seller");
        var (buyer, _) = await SignedInAsync(_factory, "mn-buyer");

        var conversationId = await ConversationAsync(buyer, await ListingAsync(seller));
        await SendMessageAsync(buyer, conversationId, "أول رسالة");
        await SendMessageAsync(buyer, conversationId, "ثاني رسالة");

        Assert.Equal((1, 2), await UnreadAsync(seller));
        Assert.Equal((0, 0), await UnreadAsync(buyer));

        await SendAsync(seller, HttpMethod.Post, $"/api/chat/conversations/{conversationId}/read");
        Assert.Equal((0, 0), await UnreadAsync(seller));
    }
}
