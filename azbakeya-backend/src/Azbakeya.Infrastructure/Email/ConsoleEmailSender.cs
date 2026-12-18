using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// The default sender: the whole message, link included, goes to the log. That is what makes the
/// verification and reset flows work on a fresh checkout with no account anywhere, and what the
/// tests read instead of an inbox.
///
/// It never pretends to have delivered anything: the line says plainly that no email was sent.
/// </summary>
public sealed class ConsoleEmailSender : IEmailSender
{
    private readonly ILogger<ConsoleEmailSender> _logger;

    public ConsoleEmailSender(ILogger<ConsoleEmailSender> logger) => _logger = logger;

    public Task SendAsync(EmailMessage message, CancellationToken ct)
    {
        _logger.LogInformation(
            "Email (console sender, nothing was delivered)\nTo: {To}\nSubject: {Subject}\n\n{Body}",
            message.To, message.Subject, message.TextBody);
        return Task.CompletedTask;
    }
}
