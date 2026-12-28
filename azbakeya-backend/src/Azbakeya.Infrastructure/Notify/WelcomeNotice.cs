using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Azbakeya.Infrastructure.Notify;

/// <summary>
/// The welcome a new account gets in its bell, once, pointing at the guide.
///
/// The words are here rather than in the row the site reads: a notification carries both languages
/// in the same row (the reader's own account decides which one is shown), which is how every other
/// notice in this file's neighbours works. The button on the row is the site's own, and the page it
/// opens is the guide.
/// </summary>
public sealed class WelcomeNotice : IWelcomeNotice
{
    /// <summary>The claim that makes it once. Changing it would send everybody a second welcome.</summary>
    public const string Kind = "welcome-notification";

    /// <summary>The notification type the bell and the site's link map read.</summary>
    public const string Type = "WELCOME";

    private readonly IEmailNoticeGate _gate;
    private readonly IDbConnectionFactory _factory;
    private readonly INotificationWriter _notifications;
    private readonly ILogger<WelcomeNotice> _logger;

    public WelcomeNotice(IEmailNoticeGate gate, IDbConnectionFactory factory, INotificationWriter notifications,
        ILogger<WelcomeNotice>? logger = null)
    {
        _gate = gate;
        _factory = factory;
        _notifications = notifications;
        _logger = logger ?? NullLogger<WelcomeNotice>.Instance;
    }

    public async Task WelcomeAsync(Guid userId, CancellationToken ct)
    {
        try
        {
            // The insert is the decision: the first caller for this account owns the row, and a
            // confirmation that arrives again - a second link, a re-confirm, a Google sign-in on an
            // address already confirmed - gets nothing back.
            if (!await _gate.ClaimAsync(Kind, userId, ct)) return;

            using var db = await _factory.OpenAsync(ct);
            await _notifications.WriteAsync(db, null, new[]
            {
                new NotificationMessage(
                    userId,
                    Type,
                    "Welcome to Azbakeya",
                    "أهلاً بيك في أزبكية",
                    "One minute on what you can do here: sell a book, buy one, or swap one you've finished.",
                    "دقيقة واحدة تعرفك تعمل إيه هنا: تبيع كتاب، تشتري كتاب، أو تبدّل كتاب خلّصته.",
                    // No entity: the row is about the guide itself, and the site's link map sends it
                    // to /guide without needing an id.
                    "guide",
                    null)
            }, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // The address is confirmed whether or not the bell gets its row.
            _logger.LogWarning(ex, "The welcome notification for {UserId} was not written.", userId);
        }
    }
}
