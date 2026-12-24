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
    public async Task NewMessageAsync(Guid recipientId, Guid messageId, string listingTitle, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(NewMessage, messageId, ct)) return;

        var recipient = await _users.FindByIdAsync(recipientId, ct);
        if (recipient?.Email is null) return;
        if (!await WantsEmailAsync(recipient.Id, ct)) return;

        var copy = EmailCopy.Build(
            recipient.PreferredLanguage,
            $"A question about “{listingTitle}”",
            $"Someone asked about “{listingTitle}”. Answer from the messages page.",
            $"سؤال عن «{listingTitle}»",
            $"وصلك سؤال عن «{listingTitle}». الرد من صفحة الرسائل.",
            "Open messages",
            EmailCopy.Link(Site, recipient.PreferredLanguage, "/messages"),
            "افتح الرسائل");

        await SendAsync(NewMessage, recipient.Email, copy, ct);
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
