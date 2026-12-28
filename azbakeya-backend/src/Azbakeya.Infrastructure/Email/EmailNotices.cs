using System.Globalization;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Azbakeya.Infrastructure.Email;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// The notices the site sends about things happening to a listing.
///
/// Four rules decide everything here. Nobody is told about something they did themselves, so a
/// seller's own click never produces a mail. Each notice is claimed once, keyed to the thing that
/// happened rather than the request that caused it, so a retry or a double click sends nothing the
/// second time. A notice never fails the action that triggered it: the action has already happened
/// and the mail is a courtesy. And nobody is mailed after they turned email off: the switch in
/// notifications.preferences is theirs, and a notice about a listing is what it is for. Account mail
/// that only they can act on, the verification link and the password reset, does not come through
/// here and is not affected by that switch.
/// </summary>
public sealed class EmailNotices : INotices
{
    public const string Published = "listing-published";
    public const string Removed = "listing-removed";
    public const string ReportReceipt = "report-receipt";
    public const string NewMessage = "message-first-unread";
    public const string ReservationReceived = "reservation-received";
    public const string ReservationSoldElsewhere = "reservation-sold-elsewhere";
    public const string ListingNeedsLook = "listing-needs-look";

    private readonly IEmailSender _email;
    private readonly IUserRepository _users;
    private readonly IEmailNoticeGate _gate;
    private readonly INotificationRepository _notifications;
    private readonly ILogger<EmailNotices> _logger;
    private readonly EmailOptions _options;

    public EmailNotices(IEmailSender email, IUserRepository users, IEmailNoticeGate gate,
        INotificationRepository notifications, IOptions<EmailOptions> options,
        ILogger<EmailNotices>? logger = null)
    {
        _email = email;
        _users = users;
        _gate = gate;
        _notifications = notifications;
        _options = options.Value;
        _logger = logger ?? NullLogger<EmailNotices>.Instance;
    }

    private string Site => _options.AppBaseUrl.TrimEnd('/');

    /// <summary>A listing just went live: the seller gets its link to share.</summary>
    public async Task PublishedAsync(Listing listing, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(Published, listing.Id, ct)) return;

        var seller = await _users.FindByIdAsync(listing.SellerId, ct);
        if (seller?.Email is null) return;
        if (!await WantsEmailAsync(seller.Id, ct)) return;

        var copy = EmailCopy.Build(
            seller.PreferredLanguage,
            "Your listing is published",
            $"“{listing.Title}” is live on Azbakeya. This is the book's link, share it with whoever is looking for it.",
            "عرضك نُشر",
            $"عرضك نُشر. هذا رابط الكتاب، شاركه مع من يبحث عنه.\n\n«{listing.Title}»",
            "Open the listing",
            EmailCopy.Link(Site, seller.PreferredLanguage, $"/books/{listing.Id}"),
            "افتح العرض");

        await SendAsync(Published, seller.Email, copy, ct);
    }

    /// <summary>A moderator took a listing down. The seller is told; their own delete is not this.</summary>
    public async Task RemovedAsync(Listing listing, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(Removed, listing.Id, ct)) return;

        var seller = await _users.FindByIdAsync(listing.SellerId, ct);
        if (seller?.Email is null) return;
        if (!await WantsEmailAsync(seller.Id, ct)) return;

        var copy = EmailCopy.Build(
            seller.PreferredLanguage,
            "Your listing was removed",
            $"“{listing.Title}” was taken down. If you did not do this, write back to us.",
            "حُذف عرضك",
            $"حُذف عرض «{listing.Title}». إن لم تكن أنت من حذفه، راسلنا.");

        await SendAsync(Removed, seller.Email, copy, ct);
    }

    /// <summary>The person who filed a report hears that it arrived, once, and never the seller.</summary>
    public async Task ReportReceiptAsync(Guid reporterId, Listing listing, Guid reportId, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(ReportReceipt, reportId, ct)) return;

        var reporter = await _users.FindByIdAsync(reporterId, ct);
        if (reporter?.Email is null) return;
        if (!await WantsEmailAsync(reporter.Id, ct)) return;

        var copy = EmailCopy.Build(
            reporter.PreferredLanguage,
            "We received your report",
            $"We received a report about “{listing.Title}”. We review it, and nothing changes on your account now.",
            "وصلنا إبلاغ عن عرض",
            $"وصلنا إبلاغ عن «{listing.Title}». نراجعه، ولن يتغيّر شيء في حسابك الآن.");

        await SendAsync(ReportReceipt, reporter.Email, copy, ct);
    }

    /// <summary>
    /// The first unread message in a conversation, and then silence until the reader opens it. The
    /// caller decides that this message is the first unread one; the claim makes sure a retry of the
    /// same message sends nothing more.
    /// </summary>
    public async Task NewMessageAsync(Guid recipientId, Guid messageId, string? listingTitle, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(NewMessage, messageId, ct)) return;

        var recipient = await _users.FindByIdAsync(recipientId, ct);
        if (recipient?.Email is null) return;
        if (!await WantsEmailAsync(recipient.Id, ct)) return;

        // A direct thread has no book to name, so the mail says what it is instead of quoting a title
        // that does not exist.
        var named = !string.IsNullOrWhiteSpace(listingTitle);
        var copy = EmailCopy.Build(
            recipient.PreferredLanguage,
            named ? $"A question about “{listingTitle}”" : "A new message on Azbakeya",
            named
                ? $"Someone asked about “{listingTitle}”. Answer from the messages page."
                : "Someone wrote to you on Azbakeya. Answer from the messages page.",
            named ? $"سؤال عن «{listingTitle}»" : "رسالة جديدة على أزبكية",
            named
                ? $"وصلك سؤال عن «{listingTitle}». الرد من صفحة الرسائل."
                : "حد كتبلك على أزبكية. الرد من صفحة الرسائل.",
            "Open messages",
            EmailCopy.Link(Site, recipient.PreferredLanguage, "/messages"),
            "افتح الرسائل");

        await SendAsync(NewMessage, recipient.Email, copy, ct);
    }

    /// <summary>
    /// A buyer is holding the seller's book: the one reservation mail that needs an action. Claimed
    /// once per reservation, so a retry or a double tap sends nothing twice.
    /// </summary>
    public async Task ReservationReceivedAsync(Guid reservationId, Guid sellerId, Guid listingId,
        string listingTitle, DateTimeOffset expiresAt, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(ReservationReceived, reservationId, ct)) return;

        var seller = await _users.FindByIdAsync(sellerId, ct);
        if (seller?.Email is null) return;
        if (!await WantsEmailAsync(seller.Id, ct)) return;

        var until = LocalTime(expiresAt, EmailCopy.IsArabic(seller.PreferredLanguage));
        var copy = EmailCopy.Build(
            seller.PreferredLanguage,
            $"Someone reserved “{listingTitle}”",
            $"A buyer is holding “{listingTitle}” until {until}. Confirm the sale when you hand it over, " +
            "or release the hold if you are not selling it to them. After twelve hours the hold ends on its own.",
            "أحدهم حجز كتابك",
            $"أحد المشترين يحجز «{listingTitle}» حتى {until}. أكّد البيع عند التسليم، أو أطلق الحجز إن لم تكن ستبيعه له. " +
            "وبعد اثنتي عشرة ساعة ينتهي الحجز من نفسه.",
            "Open the listing",
            EmailCopy.Link(Site, seller.PreferredLanguage, $"/books/{listingId}"),
            "افتح العرض");

        await SendAsync(ReservationReceived, seller.Email, copy, ct);
    }

    /// <summary>
    /// The seller marked the book sold to someone else while this buyer was holding it. Sent at
    /// once: it is the message that stops the trip.
    /// </summary>
    public async Task ReservationSoldElsewhereAsync(Guid reservationId, Guid buyerId, Guid listingId,
        string listingTitle, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(ReservationSoldElsewhere, reservationId, ct)) return;

        var buyer = await _users.FindByIdAsync(buyerId, ct);
        if (buyer?.Email is null) return;
        if (!await WantsEmailAsync(buyer.Id, ct)) return;

        var copy = EmailCopy.Build(
            buyer.PreferredLanguage,
            $"“{listingTitle}” was sold",
            $"The seller marked “{listingTitle}” sold while you were holding it, so your hold has ended. " +
            "Do not make the trip for it.",
            "بيع الكتاب الذي حجزته",
            $"علّم البائع «{listingTitle}» كمبيع وأنت تحجزه، فانتهى حجزك. لا تذهب لاستلامه.",
            "Open the listing",
            EmailCopy.Link(Site, buyer.PreferredLanguage, $"/books/{listingId}"),
            "افتح العرض");

        await SendAsync(ReservationSoldElsewhere, buyer.Email, copy, ct);
    }

    /// <summary>
    /// A listing went live that a moderator should look at. The claim is the listing, so the whole
    /// roster hears about it once and a listing that is published again does not ask again.
    ///
    /// The administrators are the recipients, not the seller: the seller is not told their listing
    /// looks thin, and nothing about this reaches a buyer. The console is an English surface, so the
    /// mail is English for every administrator; the in-app row says the same thing in both columns,
    /// which is what the bell shows an administrator reading in either language.
    /// </summary>
    public async Task ListingNeedsLookAsync(Listing listing, IReadOnlyList<string> reasons, CancellationToken ct)
    {
        if (reasons.Count == 0) return;
        if (!await _gate.ClaimAsync(ListingNeedsLook, listing.Id, ct)) return;

        var admins = await _users.ListActiveAdminsAsync(ct);
        if (admins.Count == 0) return;

        var named = !string.IsNullOrWhiteSpace(listing.Title);
        var what = named ? $"“{listing.Title.Trim()}”" : "A listing with no title";
        var because = string.Join(" and ", reasons);

        var subject = "A new listing needs a look";
        var body = $"{what} went live with {because}. Open it in the console and fix it, or take it down.";

        var rows = admins.Select(admin => new NotificationMessage(
            admin.Id, "LISTING_NEEDS_LOOK", subject, subject, body, body, "listing", listing.Id)).ToList();
        try { await _notifications.WriteAsync(rows, ct); }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "The in-app alert for listing {ListingId} was not written.", listing.Id);
        }

        var copy = EmailCopy.Build("en", subject, body, subject, body,
            "Open the console", EmailCopy.Link(Site, "en", "/admin"), "Open the console");

        foreach (var admin in admins)
        {
            if (admin.Email is null) continue;
            if (!await WantsEmailAsync(admin.Id, ct)) continue;
            await SendAsync(ListingNeedsLook, admin.Email, copy, ct);
        }
    }

    /// <summary>
    /// A time in the reader's own clock. The hold is twelve hours long and the reader is in Egypt,
    /// so a UTC stamp would be three hours out on the one line they act on. Cairo is looked up
    /// rather than assumed, because the offset changes twice a year; a machine without the zone
    /// database gets UTC and says so.
    /// </summary>
    private static string LocalTime(DateTimeOffset at, bool arabic)
    {
        try
        {
            var zone = TimeZoneInfo.FindSystemTimeZoneById("Africa/Cairo");
            return TimeZoneInfo.ConvertTime(at, zone)
                .ToString(arabic ? "d MMM، HH:mm" : "d MMM, HH:mm", CultureInfo.InvariantCulture);
        }
        catch (TimeZoneNotFoundException)
        {
            return at.UtcDateTime.ToString("d MMM, HH:mm", CultureInfo.InvariantCulture) + " UTC";
        }
        catch (InvalidTimeZoneException)
        {
            return at.UtcDateTime.ToString("d MMM, HH:mm", CultureInfo.InvariantCulture) + " UTC";
        }
    }

    /// <summary>
    /// The reader's own switch, read for every notice rather than cached: it is one indexed row, and
    /// a person who turns mail off expects the next notice to respect it, not the one after a restart.
    ///
    /// A failed read sends the notice anyway. The default with no row is on, the switch is not a
    /// reason for the action that triggered the notice to fail, and the failure is logged.
    /// </summary>
    private async Task<bool> WantsEmailAsync(Guid userId, CancellationToken ct)
    {
        try
        {
            var preferences = await _notifications.GetPreferencesAsync(userId, ct);
            return preferences.EmailEnabled;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex,
                "Could not read the email switch for {UserId}; sending the notice anyway.", userId);
            return true;
        }
    }

    private async Task SendAsync(string kind, string to, EmailCopy copy, CancellationToken ct)
    {
        try
        {
            await _email.SendAsync(new EmailMessage(to, copy.Subject, copy.TextBody, copy.HtmlBody), ct);
        }
        catch (Exception ex)
        {
            // A mail server that is down is not the seller's problem, and the action that caused the
            // notice has already happened. The row stays claimed: this notice is not retried.
            //
            // It is not lost either. The exception is the whole diagnosis: a rejected login or an
            // unverified sender arrives as an SmtpException carrying the server's own reply ("535 ...
            // Username and Password not accepted"), while a wrong host, a closed port or no DNS
            // arrives as a SocketException underneath it, and a provider that was never configured
            // arrives as the InvalidOperationException the SMTP sender throws. The body is never
            // logged: it carries links.
            _logger.LogWarning(ex,
                "Email notice {Kind} to {Recipient} was not delivered ({Failure}). " +
                "It stays claimed and is not retried.",
                kind, to, ex.GetType().Name);
        }
    }
}
