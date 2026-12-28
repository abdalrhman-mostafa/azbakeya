using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Azbakeya.Infrastructure.Push;
using Microsoft.Extensions.Options;

namespace Azbakeya.UnitTests;

public sealed class PushSubscriptionTests
{
    [Fact]
    public void ParsesWhatABrowserActuallySends()
    {
        const string token = """
            {"endpoint":"https://fcm.googleapis.com/fcm/send/abc-123","expirationTime":null,
             "keys":{"p256dh":"BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM","auth":"tBHItJI5svbpez7KI4CCXg"}}
            """;

        var parsed = PushSubscription.TryParse(token);

        Assert.NotNull(parsed);
        Assert.Equal("https://fcm.googleapis.com/fcm/send/abc-123", parsed!.Endpoint);
        Assert.StartsWith("BNcRdreA", parsed.P256dh);
        Assert.Equal("tBHItJI5svbpez7KI4CCXg", parsed.Auth);
    }

    [Theory]
    [InlineData("fcm-token-not-json")]
    [InlineData("{}")]
    [InlineData("""{"endpoint":"http://insecure.example/x","keys":{"p256dh":"a","auth":"b"}}""")]
    [InlineData("""{"endpoint":"https://example.com/x"}""")]
    [InlineData("""{"endpoint":"https://example.com/x","keys":{"p256dh":"a"}}""")]
    [InlineData("")]
    public void RefusesAnythingThatIsNotAWebSubscription(string token) =>
        Assert.Null(PushSubscription.TryParse(token));
}

public sealed class PushNotifierTests
{
    private static readonly Guid Reader = Guid.NewGuid();

    private static string Subscription(string host) =>
        "{\"endpoint\":\"https://" + host + "/send/1\",\"keys\":{\"p256dh\":\"key\",\"auth\":\"auth\"}}";

    private static (PushNotifier Notifier, FakeNotifications Repo, RecordingSender Sender) Build(
        bool pushEnabled, string language, params PushTokenRecord[] tokens)
    {
        var repo = new FakeNotifications(pushEnabled, tokens);
        var sender = new RecordingSender();
        var options = Options.Create(new PushOptions
        {
            VapidSubject = "mailto:test@azbakeya.local",
            VapidPublicKey = "public",
            VapidPrivateKey = "private",
            SiteUrl = "https://azbakeya.com/"
        });
        var notifier = new PushNotifier(repo, new FixedUser(language), sender, options);
        return (notifier, repo, sender);
    }

    private static PushNotice Notice() => new(
        Reader, "New message", "رسالة جديدة", "A question about your book.", "سؤال عن كتابك.",
        "/messages?c=conv-1");

    [Fact]
    public async Task SendsOnePushPerSubscriptionInTheReadersLanguage()
    {
        var token = new PushTokenRecord(Guid.NewGuid(), "WEB", Subscription("push.example"));
        var (notifier, _, sender) = Build(true, "ar", token);

        await notifier.NotifyAsync(Notice(), CancellationToken.None);

        var sent = Assert.Single(sender.Sent);
        Assert.Equal("رسالة جديدة", sent.Payload.Title);
        // Arabic owns the bare paths; the English site lives under /en.
        Assert.Equal("https://azbakeya.com/messages?c=conv-1", sent.Payload.Url);
    }

    [Fact]
    public async Task AnEnglishReaderGetsTheEnglishWordsAndTheEnPrefix()
    {
        var token = new PushTokenRecord(Guid.NewGuid(), "WEB", Subscription("push.example"));
        var (notifier, _, sender) = Build(true, "en", token);

        await notifier.NotifyAsync(Notice(), CancellationToken.None);

        var sent = Assert.Single(sender.Sent);
        Assert.Equal("New message", sent.Payload.Title);
        Assert.Equal("https://azbakeya.com/en/messages?c=conv-1", sent.Payload.Url);
    }

    [Fact]
    public async Task NobodyIsPushedAfterTheyTurnedPushOff()
    {
        var token = new PushTokenRecord(Guid.NewGuid(), "WEB", Subscription("push.example"));
        var (notifier, _, sender) = Build(false, "en", token);

        await notifier.NotifyAsync(Notice(), CancellationToken.None);

        Assert.Empty(sender.Sent);
    }

    [Fact]
    public async Task ANativeTokenIsSkippedRatherThanTreatedAsBroken()
    {
        var native = new PushTokenRecord(Guid.NewGuid(), "WEB", "fcm-device-token-12345");
        var web = new PushTokenRecord(Guid.NewGuid(), "WEB", Subscription("push.example"));
        var (notifier, _, sender) = Build(true, "en", native, web);

        await notifier.NotifyAsync(Notice(), CancellationToken.None);

        Assert.Single(sender.Sent);
    }

    [Fact]
    public async Task ASubscriptionTheServiceSaysIsGoneIsDeleted()
    {
        var dead = new PushTokenRecord(Guid.NewGuid(), "WEB", Subscription("dead.example"));
        var (notifier, repo, sender) = Build(true, "en", dead);
        sender.Outcome = PushOutcome.Gone;

        await notifier.NotifyAsync(Notice(), CancellationToken.None);

        Assert.Equal(new[] { dead.Id }, repo.Deleted);
    }

    [Fact]
    public async Task APushServiceThatThrowsNeverFailsTheNotice()
    {
        var token = new PushTokenRecord(Guid.NewGuid(), "WEB", Subscription("push.example"));
        var (notifier, repo, sender) = Build(true, "en", token);
        sender.Throws = true;

        await notifier.NotifyAsync(Notice(), CancellationToken.None);

        Assert.Empty(repo.Deleted);
    }

    private sealed class RecordingSender : IPushSender
    {
        public List<(PushSubscriptionInfo Subscription, PushPayload Payload)> Sent { get; } = new();
        public PushOutcome Outcome { get; set; } = PushOutcome.Sent;
        public bool Throws { get; set; }

        public Task<PushOutcome> SendAsync(PushSubscriptionInfo subscription, PushPayload payload, CancellationToken ct)
        {
            if (Throws) throw new HttpRequestException("the push service is down");
            Sent.Add((subscription, payload));
            return Task.FromResult(Outcome);
        }
    }

    private sealed class FakeNotifications : INotificationRepository
    {
        private readonly bool _pushEnabled;
        private readonly IReadOnlyList<PushTokenRecord> _tokens;

        public FakeNotifications(bool pushEnabled, IReadOnlyList<PushTokenRecord> tokens)
        {
            _pushEnabled = pushEnabled;
            _tokens = tokens;
        }

        public List<Guid> Deleted { get; } = new();

        public Task WriteAsync(IReadOnlyList<NotificationMessage> messages, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<NotificationPreferences> GetPreferencesAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(new NotificationPreferences(true, _pushEnabled, true, false));

        public Task<IReadOnlyList<PushTokenRecord>> ListPushTokensAsync(Guid userId, string platform,
            CancellationToken ct) => Task.FromResult(_tokens);

        public Task<bool> DeletePushTokenByIdAsync(Guid id, CancellationToken ct)
        {
            Deleted.Add(id);
            return Task.FromResult(true);
        }

        public Task<(IReadOnlyList<NotificationItem> Items, int Total, int Unread)> ListAsync(Guid userId,
            bool unreadOnly, int page, int pageSize, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> MarkReadAsync(Guid userId, Guid notificationId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<int> MarkAllReadAsync(Guid userId, CancellationToken ct) => throw new NotSupportedException();

        public Task<NotificationPreferences> SavePreferencesAsync(Guid userId, NotificationPreferences preferences,
            CancellationToken ct) => throw new NotSupportedException();

        public Task<Guid?> SavePushTokenAsync(Guid userId, string platform, string deviceToken, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> DeletePushTokenAsync(Guid userId, string deviceToken, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    private sealed class FixedUser : IUserRepository
    {
        private readonly User _user;

        public FixedUser(string language) => _user = new User
        {
            Id = Reader,
            FullName = "A Reader",
            AccountType = AccountType.INDIVIDUAL,
            AccountStatus = AccountStatus.ACTIVE,
            PreferredLanguage = language
        };

        public Task<User?> FindByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<User?>(id == _user.Id ? _user : null);

        public Task<IReadOnlyList<User>> ListActiveAdminsAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<User>>(Array.Empty<User>());

        public Task<User?> FindByEmailAsync(string email, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> EmailExistsAsync(string email, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> PhoneExistsAsync(string phone, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid> CreateAsync(NewUser user, CancellationToken ct) => throw new NotSupportedException();

        public Task UpdateProfileAsync(Guid userId, string fullName, string? whatsapp, string? facebook,
            string? instagram, string? website, string? tiktok, short? districtId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task CreateBookstoreProfileAsync(Guid userId, string storeName, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<PublicUserProfile?> FindPublicProfileAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> SetEmailVerifiedAsync(Guid userId, DateTimeOffset verifiedAt, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> SetPreferredLanguageAsync(Guid userId, string language, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task CompleteOnboardingAsync(Guid userId, string? phone, short? districtId, DateTimeOffset now,
            CancellationToken ct) => throw new NotSupportedException();

        public Task SkipOnboardingAsync(Guid userId, DateTimeOffset now, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> SetSellingAccountTypeAsync(Guid userId, AccountType accountType, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> SetPasswordHashAsync(Guid userId, string passwordHash, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<GoogleLinkResult> LinkOrCreateGoogleUserAsync(GoogleUserInfo identity, DateTimeOffset now,
            CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> CloseAccountAsync(Guid userId, DateTimeOffset now, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Dictionary<string, object>?> ExportAsync(Guid userId, CancellationToken ct) =>
            throw new NotSupportedException();
    }
}
