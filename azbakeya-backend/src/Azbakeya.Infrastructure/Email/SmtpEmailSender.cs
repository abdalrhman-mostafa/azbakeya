using System.Net;
using System.Net.Mail;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// The real sender. Any provider that speaks SMTP works (Resend, Postmark, Mailgun, Amazon SES,
/// Google Workspace) because none of them needs anything more than a host, a port, a username and
/// a password, all of which come from configuration:
///
///   Email__Provider=smtp
///   Email__FromAddress=no-reply@yourdomain.com
///   Email__Smtp__Host=smtp.yourprovider.com
///   Email__Smtp__Port=587
///   Email__Smtp__Username=...
///   Email__Smtp__Password=...
///   Email__Smtp__Security=starttls
///
/// A message that cannot be sent is logged and swallowed by the caller, never turned into a 500 on
/// the request that asked for it.
/// </summary>
public sealed class SmtpEmailSender : IEmailSender
{
    private readonly EmailOptions _options;
    private readonly ILogger<SmtpEmailSender> _logger;

    public SmtpEmailSender(IOptions<EmailOptions> options, ILogger<SmtpEmailSender> logger)
    {
        _options = options.Value;
        _logger = logger;
    }

    public async Task SendAsync(EmailMessage message, CancellationToken ct)
    {
        var smtp = _options.Smtp;
        if (string.IsNullOrWhiteSpace(smtp.Host))
            throw new InvalidOperationException("Email:Provider is smtp but Email:Smtp:Host is empty.");

        using var client = new SmtpClient(smtp.Host, smtp.Port)
        {
            EnableSsl = !smtp.Security.Equals("none", StringComparison.OrdinalIgnoreCase),
            DeliveryMethod = SmtpDeliveryMethod.Network,
            Timeout = Math.Max(smtp.TimeoutSeconds, 5) * 1000
        };

        if (!string.IsNullOrWhiteSpace(smtp.Username))
            client.Credentials = new NetworkCredential(smtp.Username, smtp.Password);

        using var mail = new MailMessage
        {
            From = new MailAddress(_options.FromAddress, _options.FromName),
            Subject = message.Subject,
            Body = message.TextBody,
            IsBodyHtml = false
        };
        mail.To.Add(message.To);
        if (!string.IsNullOrWhiteSpace(message.ReplyTo)) mail.ReplyToList.Add(message.ReplyTo);
        if (!string.IsNullOrWhiteSpace(message.HtmlBody))
            mail.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(
                message.HtmlBody, null, "text/html"));

        ct.ThrowIfCancellationRequested();
        await client.SendMailAsync(mail, ct);
        _logger.LogInformation("Email sent to {To}: {Subject}", message.To, message.Subject);
    }
}
