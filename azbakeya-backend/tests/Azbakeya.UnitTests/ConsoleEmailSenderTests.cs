using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Email;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The console sender is the default, and in Development it writes the whole message so the flows
/// work on a fresh checkout. Everywhere else the body carries a single-use verification or reset
/// link, so it must not reach a log.
/// </summary>
public class ConsoleEmailSenderTests
{
    private sealed class CapturingLogger : ILogger<ConsoleEmailSender>
    {
        public List<string> Lines { get; } = new();

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter) => Lines.Add(formatter(state, exception));
    }

    private static EmailMessage Message() => new(
        "seller@example.com",
        "Reset your password",
        "Open this link to choose a new password: https://azbakeya.com/reset-password?token=SECRET-TOKEN");

    [Fact]
    public async Task Development_Writes_The_Whole_Message()
    {
        var logger = new CapturingLogger();
        await new ConsoleEmailSender(logger, includeBody: true).SendAsync(Message(), CancellationToken.None);

        var line = Assert.Single(logger.Lines);
        Assert.Contains("SECRET-TOKEN", line);
        Assert.Contains("nothing was delivered", line);
    }

    [Fact]
    public async Task Outside_Development_The_Link_Is_Not_Logged()
    {
        var logger = new CapturingLogger();
        await new ConsoleEmailSender(logger, includeBody: false).SendAsync(Message(), CancellationToken.None);

        var line = Assert.Single(logger.Lines);
        Assert.DoesNotContain("SECRET-TOKEN", line);
        Assert.DoesNotContain("reset-password", line);
        // The envelope is still recorded, so an operator can see the attempt...
        Assert.Contains("seller@example.com", line);
        Assert.Contains("Reset your password", line);
        // ...and the line says exactly what to set to make it send.
        Assert.Contains("Email__Provider=smtp", line);
        Assert.Contains("Email__Smtp__Host", line);
    }
}
