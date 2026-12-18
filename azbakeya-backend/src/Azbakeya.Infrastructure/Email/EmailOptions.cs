namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// Everything the email layer reads from configuration. No value here is a secret except
/// Smtp:Password, and none of them has a working default: with no configuration at all the
/// provider stays "console" and nothing leaves the machine.
/// </summary>
public sealed class EmailOptions
{
    /// <summary>"console" (default) or "smtp".</summary>
    public string Provider { get; init; } = "console";

    public string FromAddress { get; init; } = "no-reply@azbakeya.local";
    public string FromName { get; init; } = "Azbakeya";

    /// <summary>Where the emailed links point: the site the person is using, not the API.</summary>
    public string AppBaseUrl { get; init; } = "http://localhost:3000";

    /// <summary>How long a verification link lives.</summary>
    public int VerifyTokenHours { get; init; } = 24;

    /// <summary>How long a password reset link lives. Short on purpose.</summary>
    public int ResetTokenMinutes { get; init; } = 60;

    public SmtpOptions Smtp { get; init; } = new();

    public sealed class SmtpOptions
    {
        public string Host { get; init; } = "";
        public int Port { get; init; } = 587;
        public string Username { get; init; } = "";
        public string Password { get; init; } = "";

        /// <summary>"starttls" (default, port 587), "ssl" (port 465) or "none".</summary>
        public string Security { get; init; } = "starttls";

        public int TimeoutSeconds { get; init; } = 30;
    }
}
