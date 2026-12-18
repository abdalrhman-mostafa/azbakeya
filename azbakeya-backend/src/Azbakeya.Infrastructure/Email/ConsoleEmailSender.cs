using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// The default sender. It never pretends to have delivered anything: the line says plainly that no
/// email was sent.
///
/// In development it writes the whole message, link included, which is what makes the verification
/// and reset flows work on a fresh checkout with no account anywhere and what the tests read instead
/// of an inbox. Outside development it writes the envelope only: the body carries single-use
/// verification and password-reset links, and a log is not a private place. A deployment that ends up
/// on this sender cannot hand out account takeovers through its logs, it just cannot send mail, and
/// the line says what to set.
/// </summary>
public sealed class ConsoleEmailSender : IEmailSender
{
    private readonly ILogger<ConsoleEmailSender> _logger;
    private readonly bool _includeBody;

    public ConsoleEmailSender(ILogger<ConsoleEmailSender> logger, bool includeBody)
    {
        _logger = logger;
        _includeBody = includeBody;
    }

    public Task SendAsync(EmailMessage message, CancellationToken ct)
    {
        if (_includeBody)
        {
            _logger.LogInformation(
                "Email (console sender, nothing was delivered)\nTo: {To}\nSubject: {Subject}\n\n{Body}",
                message.To, message.Subject, message.TextBody);
            return Task.CompletedTask;
        }

        _logger.LogWarning(
            "Email (console sender, nothing was delivered, body withheld)\nTo: {To}\nSubject: {Subject}\n" +
            "The body is not written outside Development: it carries the verification and reset links. " +
            "To deliver this mail set Email__Provider=smtp with Email__Smtp__Host, Email__Smtp__Port, " +
            "Email__Smtp__Username, Email__Smtp__Password and Email__FromAddress.",
            message.To, message.Subject);
        return Task.CompletedTask;
    }
}
