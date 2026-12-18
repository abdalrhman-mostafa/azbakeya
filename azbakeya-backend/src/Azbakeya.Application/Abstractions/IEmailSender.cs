namespace Azbakeya.Application.Abstractions;

/// <summary>One transactional email. Plain text always; HTML when the sender can carry it.</summary>
public sealed record EmailMessage(
    string To,
    string Subject,
    string TextBody,
    string? HtmlBody = null,
    string? ReplyTo = null);

/// <summary>
/// The one way this system sends email. Two implementations ship:
///
///   ConsoleEmailSender  writes the message to the log and sends nothing. In Development the whole
///                       message goes in, link included, which is what the tests read; anywhere else
///                       only the envelope, because the body carries single-use reset links. No
///                       account, no credentials, nothing to configure, and it is the default.
///   SmtpEmailSender     any provider that speaks SMTP, configured entirely from Email:Smtp:*. The
///                       credentials are never in this repository and never have a default.
///
/// Nothing above this interface knows which one is running.
/// </summary>
public interface IEmailSender
{
    Task SendAsync(EmailMessage message, CancellationToken ct);
}
