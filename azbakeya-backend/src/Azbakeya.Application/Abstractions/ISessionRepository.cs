namespace Azbakeya.Application.Abstractions;

public sealed record ActiveSession(Guid SessionId, Guid UserId, DateTimeOffset ExpiresAt);

public interface ISessionRepository
{
    Task CreateAsync(Guid userId, string tokenHash, DateTimeOffset expiresAt, string? userAgent, string? ip, CancellationToken ct);
    Task<ActiveSession?> FindActiveAsync(string tokenHash, DateTimeOffset now, CancellationToken ct);
    Task RevokeAsync(string tokenHash, DateTimeOffset now, CancellationToken ct);
    Task RevokeAllForUserAsync(Guid userId, DateTimeOffset now, CancellationToken ct);
}
