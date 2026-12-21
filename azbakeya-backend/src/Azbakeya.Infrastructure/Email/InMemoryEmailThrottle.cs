using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Infrastructure.Email;

/// <summary>
/// The email budgets, counted in memory per process.
///
/// In memory on purpose: this is a speed bump for a script, not an accounting ledger. A restart
/// forgets the counts, which at worst lets a few extra messages through; it never blocks a person
/// who is trying to sign up.
/// </summary>
public sealed class InMemoryEmailThrottle : IEmailThrottle
{
    private static readonly TimeSpan Window = TimeSpan.FromHours(1);

    private readonly object _gate = new();
    private readonly Dictionary<string, List<DateTimeOffset>> _byAddress = new(StringComparer.OrdinalIgnoreCase);
    private readonly List<DateTimeOffset> _all = new();
    private readonly int _perAddressPerHour;
    private readonly int _totalPerHour;
    private readonly ILogger<InMemoryEmailThrottle> _logger;

    public InMemoryEmailThrottle(IConfiguration config, ILogger<InMemoryEmailThrottle> logger)
    {
        // Three an hour covers a mistyped address and two retries. The total is generous enough for
        // a launch day and small enough that a script cannot drain a mail provider's allowance.
        _perAddressPerHour = Math.Max(config.GetValue("Email:Throttle:PerAddressPerHour", 3), 1);
        _totalPerHour = Math.Max(config.GetValue("Email:Throttle:TotalPerHour", 400), 1);
        _logger = logger;
    }

    public bool TryAcquire(string? address, DateTimeOffset now)
    {
        var key = (address ?? string.Empty).Trim().ToLowerInvariant();

        lock (_gate)
        {
            Prune(now);

            if (_all.Count >= _totalPerHour)
            {
                _logger.LogWarning("Email budget for the hour is spent ({Count}); nothing more is sent.",
                    _all.Count);
                return false;
            }

            if (key.Length > 0)
            {
                if (!_byAddress.TryGetValue(key, out var recent))
                {
                    recent = new List<DateTimeOffset>(_perAddressPerHour);
                    _byAddress[key] = recent;
                }

                if (recent.Count >= _perAddressPerHour)
                {
                    _logger.LogWarning(
                        "Email budget for one address is spent ({Count} in the last hour); not sending again.",
                        recent.Count);
                    return false;
                }

                recent.Add(now);
            }

            _all.Add(now);
            return true;
        }
    }

    private void Prune(DateTimeOffset now)
    {
        var cutoff = now - Window;

        _all.RemoveAll(at => at < cutoff);

        var empty = new List<string>();
        foreach (var (key, times) in _byAddress)
        {
            times.RemoveAll(at => at < cutoff);
            if (times.Count == 0) empty.Add(key);
        }

        foreach (var key in empty) _byAddress.Remove(key);
    }
}
