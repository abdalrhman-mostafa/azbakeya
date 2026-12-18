namespace Azbakeya.Application.Abstractions;

/// <summary>The two kinds of link this system emails. Stored as these exact strings.</summary>
public static class EmailTokenPurposes
{
    public const string VerifyEmail = "VERIFY_EMAIL";
    public const string ResetPassword = "RESET_PASSWORD";
}

/// <summary>
/// Single-use, expiring links. Only the hash of a token is stored, so a copy of the table cannot be
/// turned back into a working link.
/// </summary>
public interface IEmailTokenRepository
{
    /// <summary>
    /// Stores a new token hash and kills every earlier unconsumed token of the same purpose for that
    /// user, so only the newest link in an inbox works.
    /// </summary>
    Task IssueAsync(Guid userId, string purpose, string tokenHash, DateTimeOffset expiresAt, string? requestedIp, CancellationToken ct);

    /// <summary>
    /// Consumes the token in one atomic statement and returns its user. Null when the token is
    /// unknown, already used, of another purpose, or expired: the caller cannot tell which.
    /// </summary>
    Task<Guid?> ConsumeAsync(string tokenHash, string purpose, DateTimeOffset now, CancellationToken ct);
}
