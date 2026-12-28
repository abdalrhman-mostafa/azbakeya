using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Azbakeya.Domain.Users;
using Azbakeya.Infrastructure.Email;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// Two rules the notices keep beyond "send it", both of which used to be broken: a reader who turned
/// email off is not mailed, and a send that fails is logged with its cause instead of disappearing
/// into an empty catch.
///
/// These run against fakes rather than the database. What is being pinned is the decision the notice
/// makes, not the SQL underneath it: the claim stays one per event, the switch is honoured, and a
/// failure is loud but never thrown back at the action that caused it.
/// </summary>
public class EmailNoticeTests
{
    private static readonly Guid ReaderId = Guid.Parse("11111111-1111-1111-1111-111111111111");

    private static Harness Build(bool emailEnabled, Exception? sendThrows = null) =>
        new(emailEnabled, sendThrows);

    [Fact]
    public async Task A_Reader_Who_Turned_Email_Off_Is_Not_Mailed()
    {
        var harness = Build(emailEnabled: false);

        await harness.Notices.NewMessageAsync(ReaderId, Guid.NewGuid(), "The Book", CancellationToken.None);

        Assert.Empty(harness.Sender.Sent);
    }

    [Fact]
    public async Task A_Reader_Who_Left_Email_On_Is_Mailed_Once_Per_Event()
    {
        var harness = Build(emailEnabled: true);
        var messageId = Guid.NewGuid();

        await harness.Notices.NewMessageAsync(ReaderId, messageId, "The Book", CancellationToken.None);
        // The same message again: the claim was taken by the first call, so nothing more is sent.
        await harness.Notices.NewMessageAsync(ReaderId, messageId, "The Book", CancellationToken.None);

        var message = Assert.Single(harness.Sender.Sent);
        Assert.Equal("reader@example.com", message.To);
        Assert.Contains("The Book", message.Subject);
    }

    [Fact]
    public async Task A_Failed_Send_Is_Logged_With_Its_Cause_And_Never_Thrown()
    {
        var failure = new InvalidOperationException("Email:Provider is smtp but Email:Smtp:Host is empty.");
        var harness = Build(emailEnabled: true, sendThrows: failure);

        // A notice never fails the action that triggered it.
        await harness.Notices.NewMessageAsync(ReaderId, Guid.NewGuid(), "The Book", CancellationToken.None);

        var entry = Assert.Single(harness.Logger.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        // The exception itself is attached, which is what tells a rejected login from a wrong host.
        Assert.Same(failure, entry.Exception);
        Assert.Contains("message-first-unread", entry.Message);
        Assert.Contains("reader@example.com", entry.Message);
        Assert.Contains(nameof(InvalidOperationException), entry.Message);
    }

    [Fact]
    public async Task A_Reader_Whose_Switch_Cannot_Be_Read_Still_Gets_The_Notice()
    {
        var harness = new Harness(emailEnabled: true, sendThrows: null, preferenceReadThrows: true);

        await harness.Notices.NewMessageAsync(ReaderId, Guid.NewGuid(), "The Book", CancellationToken.None);

        Assert.Single(harness.Sender.Sent);
        Assert.Contains(harness.Logger.Entries, e => e.Level == LogLevel.Warning);
    }

    [Fact]
    public async Task Every_Administrator_Hears_About_A_Listing_That_Needs_A_Look_Once()
    {
        var harness = new NeedsLookHarness();

        var listing = NeedsLookHarness.BareListing();
        await harness.Notices.ListingNeedsLookAsync(listing, new[] { "no title" }, CancellationToken.None);
        // The claim is the listing: publishing it again does not ask a second time.
        await harness.Notices.ListingNeedsLookAsync(listing, new[] { "no title" }, CancellationToken.None);

        Assert.Equal(2, harness.Sender.Sent.Count);
        Assert.Contains(harness.Sender.Sent, mail => mail.To == "one@example.com");
        Assert.Contains(harness.Sender.Sent, mail => mail.To == "two@example.com");
        var inApp = Assert.Single(harness.Notifications.Written);
        Assert.Equal(2, inApp.Count);
        Assert.All(inApp, row => Assert.Equal(listing.Id, row.EntityId));
        Assert.All(inApp, row => Assert.Contains("no title", row.BodyEn));
    }

    [Fact]
    public async Task An_Administrator_Who_Turned_Email_Off_Still_Gets_The_In_App_Alert()
    {
        var harness = new NeedsLookHarness(emailEnabled: false);

        await harness.Notices.ListingNeedsLookAsync(NeedsLookHarness.BareListing(), new[] { "no photo" },
            CancellationToken.None);

        Assert.Empty(harness.Sender.Sent);
        Assert.Single(harness.Notifications.Written);
    }

    private sealed class Harness
    {
        public Harness(bool emailEnabled, Exception? sendThrows, bool preferenceReadThrows = false)
        {
            Sender = new RecordingSender(sendThrows);
            Logger = new RecordingLogger();
            Gate = new RecordingGate();
            Notices = new EmailNotices(
                Sender,
                new SingleUserRepository(new User
                {
                    Id = ReaderId,
                    FullName = "Reader",
                    Email = "reader@example.com",
                    AccountType = AccountType.INDIVIDUAL,
                    AccountStatus = AccountStatus.ACTIVE
                }),
                Gate,
                new FixedPreferences(emailEnabled, preferenceReadThrows),
                Options.Create(new EmailOptions()),
                Logger);
        }

        public EmailNotices Notices { get; }
        public RecordingSender Sender { get; }
        public RecordingLogger Logger { get; }
        public RecordingGate Gate { get; }
    }

    private sealed class RecordingSender : IEmailSender
    {
        private readonly Exception? _throws;

        public RecordingSender(Exception? throws) => _throws = throws;

        public List<EmailMessage> Sent { get; } = new();

        public Task SendAsync(EmailMessage message, CancellationToken ct)
        {
            if (_throws is not null) throw _throws;
            Sent.Add(message);
            return Task.CompletedTask;
        }
    }

    private sealed class RecordingGate : IEmailNoticeGate
    {
        private readonly HashSet<(string Kind, Guid Subject)> _claimed = new();

        public Task<bool> ClaimAsync(string kind, Guid subjectId, CancellationToken ct) =>
            Task.FromResult(_claimed.Add((kind, subjectId)));
    }

    private sealed class FixedPreferences : INotificationRepository
    {
        private readonly bool _emailEnabled;
        private readonly bool _throws;

        public FixedPreferences(bool emailEnabled, bool throws)
        {
            _emailEnabled = emailEnabled;
            _throws = throws;
        }

        public Task WriteAsync(IReadOnlyList<NotificationMessage> messages, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<NotificationPreferences> GetPreferencesAsync(Guid userId, CancellationToken ct) =>
            _throws
                ? throw new InvalidOperationException("preferences are unreachable")
                : Task.FromResult(new NotificationPreferences(true, true, _emailEnabled, false));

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

        public Task<IReadOnlyList<PushTokenRecord>> ListPushTokensAsync(Guid userId, string platform,
            CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> DeletePushTokenByIdAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    private sealed class NeedsLookHarness
    {
        public NeedsLookHarness(bool emailEnabled = true)
        {
            Sender = new RecordingSender(null);
            Notifications = new RecordingNotifications(emailEnabled);
            Notices = new EmailNotices(
                Sender,
                new AdminRoster(),
                new RecordingGate(),
                Notifications,
                Options.Create(new EmailOptions()));
        }

        public EmailNotices Notices { get; }
        public RecordingSender Sender { get; }
        public RecordingNotifications Notifications { get; }

        public static Listing BareListing() => new()
        {
            Id = Guid.Parse("44444444-4444-4444-4444-444444444444"),
            SellerId = Guid.Parse("55555555-5555-5555-5555-555555555555"),
            Title = "",
            Language = "ar",
            GenreId = 1,
            GovernorateId = 1,
            DistrictId = 1,
            ListingType = ListingType.SALE,
            Condition = ListingCondition.GOOD,
            Quantity = 1,
            SellerType = SellerType.INDIVIDUAL,
            SourceMethod = SourceMethod.PHOTO_MANUAL,
            Status = ListingStatus.ACTIVE,
            CreatedAt = DateTimeOffset.UnixEpoch,
            UpdatedAt = DateTimeOffset.UnixEpoch
        };
    }

    private sealed class RecordingNotifications : INotificationRepository
    {
        private readonly bool _emailEnabled;

        public RecordingNotifications(bool emailEnabled) => _emailEnabled = emailEnabled;

        public List<IReadOnlyList<NotificationMessage>> Written { get; } = new();

        public Task WriteAsync(IReadOnlyList<NotificationMessage> messages, CancellationToken ct)
        {
            Written.Add(messages);
            return Task.CompletedTask;
        }

        public Task<NotificationPreferences> GetPreferencesAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(new NotificationPreferences(true, true, _emailEnabled, false));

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

        public Task<IReadOnlyList<PushTokenRecord>> ListPushTokensAsync(Guid userId, string platform,
            CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> DeletePushTokenByIdAsync(Guid id, CancellationToken ct) => throw new NotSupportedException();
    }

    private sealed class AdminRoster : IUserRepository
    {
        private static readonly IReadOnlyList<User> Admins = new[]
        {
            new User
            {
                Id = Guid.Parse("66666666-6666-6666-6666-666666666666"),
                FullName = "One",
                Email = "one@example.com",
                AccountType = AccountType.ADMIN,
                AccountStatus = AccountStatus.ACTIVE
            },
            new User
            {
                Id = Guid.Parse("77777777-7777-7777-7777-777777777777"),
                FullName = "Two",
                Email = "two@example.com",
                AccountType = AccountType.ADMIN,
                AccountStatus = AccountStatus.ACTIVE
            }
        };

        public Task<IReadOnlyList<User>> ListActiveAdminsAsync(CancellationToken ct) => Task.FromResult(Admins);

        public Task<User?> FindByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Admins.FirstOrDefault(admin => admin.Id == id));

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

    private sealed class SingleUserRepository : IUserRepository
    {
        private readonly User _user;

        public SingleUserRepository(User user) => _user = user;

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

    private sealed class RecordingLogger : ILogger<EmailNotices>
    {
        public List<LogEntry> Entries { get; } = new();

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter) =>
            Entries.Add(new LogEntry(logLevel, formatter(state, exception), exception));
    }

    private sealed record LogEntry(LogLevel Level, string Message, Exception? Exception);
}
