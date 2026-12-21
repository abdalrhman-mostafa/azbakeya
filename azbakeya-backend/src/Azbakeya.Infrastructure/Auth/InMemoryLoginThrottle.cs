using System.Collections.Concurrent;
using Azbakeya.Application.Abstractions;

namespace Azbakeya.Infrastructure.Auth;

/// <summary>
/// Per-account login lockout, held in memory.
///
/// In memory is enough for one API process, which is what runs the site today: the state only has
/// to outlive a burst of guesses, and a restart clearing it is not a loss worth a table. If the API
/// is ever run as more than one instance this becomes per-instance, and the failures need to move to
/// the database or a shared cache.
/// </summary>
public sealed class InMemoryLoginThrottle(IClock clock) : ILoginThrottle
{
    private const int FailuresBeforeWaiting = 5;
    private static readonly TimeSpan Wait = TimeSpan.FromMinutes(15);

    private sealed record Failures(int Count, DateTimeOffset FirstAt);

    private readonly ConcurrentDictionary<string, Failures> _byAccount = new(StringComparer.OrdinalIgnoreCase);

    public bool IsLocked(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return false;
        var key = email.Trim();
        if (!_byAccount.TryGetValue(key, out var failures)) return false;

        if (clock.UtcNow - failures.FirstAt > Wait)
        {
            _byAccount.TryRemove(key, out _);
            return false;
        }

        return failures.Count >= FailuresBeforeWaiting;
    }

    public void RecordFailure(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return;
        var key = email.Trim();
        _byAccount.AddOrUpdate(
            key,
            _ => new Failures(1, clock.UtcNow),
            (_, current) => clock.UtcNow - current.FirstAt > Wait
                ? new Failures(1, clock.UtcNow)
                : current with { Count = current.Count + 1 });
    }

    public void Clear(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return;
        _byAccount.TryRemove(email.Trim(), out _);
    }
}
