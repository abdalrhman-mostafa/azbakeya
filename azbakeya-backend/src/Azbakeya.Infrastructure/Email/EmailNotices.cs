using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Azbakeya.Infrastructure.Email;
using Microsoft.Extensions.Options;

namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// The notices the site sends about things happening to a listing.
///
/// Three rules decide everything here. Nobody is told about something they did themselves, so a
/// seller's own click never produces a mail. Each notice is claimed once, keyed to the thing that
/// happened rather than the request that caused it, so a retry or a double click sends nothing the
/// second time. And a notice never fails the action that triggered it: the action has already
/// happened and the mail is a courtesy.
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
    private readonly EmailOptions _options;

    public EmailNotices(IEmailSender email, IUserRepository users, IEmailNoticeGate gate,
        IOptions<EmailOptions> options)
    {
        _email = email;
        _users = users;
        _gate = gate;
        _options = options.Value;
    }

    private string Site => _options.AppBaseUrl.TrimEnd('/');

    /// <summary>A listing just went live: the seller gets its link to share.</summary>
    public async Task PublishedAsync(Listing listing, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(Published, listing.Id, ct)) return;

        var seller = await _users.FindByIdAsync(listing.SellerId, ct);
        if (seller?.Email is null) return;

        var copy = EmailCopy.Build(
            seller.PreferredLanguage,
            "Your listing is published",
            $"“{listing.Title}” is live on Azbakeya. This is the book's link, share it with whoever is looking for it.",
            "عرضك نُشر",
            $"عرضك نُشر. هذا رابط الكتاب، شاركه مع من يبحث عنه.\n\n«{listing.Title}»",
            "Open the listing",
            EmailCopy.Link(Site, seller.PreferredLanguage, $"/books/{listing.Id}"),
            "افتح العرض");

        await SendAsync(seller.Email, copy, ct);
    }

    /// <summary>A moderator took a listing down. The seller is told; their own delete is not this.</summary>
    public async Task RemovedAsync(Listing listing, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(Removed, listing.Id, ct)) return;

        var seller = await _users.FindByIdAsync(listing.SellerId, ct);
        if (seller?.Email is null) return;

        var copy = EmailCopy.Build(
            seller.PreferredLanguage,
            "Your listing was removed",
            $"“{listing.Title}” was taken down. If you did not do this, write back to us.",
            "حُذف عرضك",
            $"حُذف عرض «{listing.Title}». إن لم تكن أنت من حذفه، راسلنا.");

        await SendAsync(seller.Email, copy, ct);
    }

    /// <summary>The person who filed a report hears that it arrived, once, and never the seller.</summary>
    public async Task ReportReceiptAsync(Guid reporterId, Listing listing, Guid reportId, CancellationToken ct)
    {
        if (!await _gate.ClaimAsync(ReportReceipt, reportId, ct)) return;

        var reporter = await _users.FindByIdAsync(reporterId, ct);
        if (reporter?.Email is null) return;

        var copy = EmailCopy.Build(
            reporter.PreferredLanguage,
            "We received your report",
            $"We received a report about “{listing.Title}”. We review it, and nothing changes on your account now.",
            "وصلنا إبلاغ عن عرض",
            $"وصلنا إبلاغ عن «{listing.Title}». نراجعه، ولن يتغيّر شيء في حسابك الآن.");

        await SendAsync(reporter.Email, copy, ct);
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

        var copy = EmailCopy.Build(
            recipient.PreferredLanguage,
            $"A question about “{listingTitle}”",
            $"Someone asked about “{listingTitle}”. Answer from the messages page.",
            $"سؤال عن «{listingTitle}»",
            $"وصلك سؤال عن «{listingTitle}». الرد من صفحة الرسائل.",
            "Open messages",
            EmailCopy.Link(Site, recipient.PreferredLanguage, "/messages"),
            "افتح الرسائل");

        await SendAsync(recipient.Email, copy, ct);
    }

    private async Task SendAsync(string to, EmailCopy copy, CancellationToken ct)
    {
        try
        {
            await _email.SendAsync(new EmailMessage(to, copy.Subject, copy.TextBody, copy.HtmlBody), ct);
        }
        catch
        {
            // A mail server that is down is not the seller's problem, and the action that caused the
            // notice has already happened. The row stays claimed: this notice is not retried.
        }
    }
}
