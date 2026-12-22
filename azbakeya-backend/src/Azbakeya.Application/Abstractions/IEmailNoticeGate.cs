namespace Azbakeya.Application.Abstractions;

/// <summary>
/// Decides which notices actually go out. The claim is the insert: the first caller for a
/// (kind, subject) pair owns the send and every later one gets nothing.
/// </summary>
public interface IEmailNoticeGate
{
    /// <summary>True when this call owns the send for that notice, false when it was already sent.</summary>
    Task<bool> ClaimAsync(string kind, Guid subjectId, CancellationToken ct);
}
