using System.Diagnostics;

namespace Azbakeya.Api.Health;

/// <summary>
/// How many requests have failed recently, counted in memory.
///
/// The site had no error visibility at all: an endpoint answered 500 and the only witness was the
/// container's stdout, which nobody reads. This is the smallest thing that turns that into something
/// a machine can watch: every 5xx is counted, and /health/report answers with the counts so a
/// scheduled check can alert on them.
///
/// In memory and per process on purpose. It answers "is the site failing right now", which is what
/// an alert needs; it is not an error log, and the paths it keeps are never served to the public.
/// </summary>
public sealed class ErrorSignal
{
    private const int Capacity = 200;
    private static readonly TimeSpan Retention = TimeSpan.FromHours(24);

    private readonly record struct Failure(DateTimeOffset At, int Status, string Path);

    private readonly object _gate = new();
    private readonly Queue<Failure> _recent = new();

    public void Record(int status, string path, DateTimeOffset now)
    {
        if (status < 500) return;

        lock (_gate)
        {
            _recent.Enqueue(new Failure(now, status, path));

            while (_recent.Count > 0 && (now - _recent.Peek().At > Retention || _recent.Count > Capacity))
                _recent.Dequeue();
        }
    }

    /// <summary>Counts inside each window, plus when the newest failure happened.</summary>
    public (int Last15Minutes, int LastHour, DateTimeOffset? LastAt) Snapshot(DateTimeOffset now)
    {
        lock (_gate)
        {
            var quarterHour = 0;
            var hour = 0;
            foreach (var failure in _recent)
            {
                var age = now - failure.At;
                if (age <= TimeSpan.FromMinutes(15)) quarterHour++;
                if (age <= TimeSpan.FromHours(1)) hour++;
            }

            return (quarterHour, hour, _recent.Count == 0 ? null : _recent.Last().At);
        }
    }

    /// <summary>The newest failures, newest last. For an administrator, never for a public caller.</summary>
    public IReadOnlyList<(DateTimeOffset At, int Status, string Path)> Recent(int take)
    {
        lock (_gate)
        {
            return _recent
                .Skip(Math.Max(0, _recent.Count - take))
                .Select(failure => (failure.At, failure.Status, failure.Path))
                .ToList();
        }
    }
}

/// <summary>
/// Counts the responses that mean the site is broken, on the way out.
///
/// Registered outermost, after the forwarded-headers middleware and before the exception handler, so
/// it sees the status the client actually received whether the failure came from a handler returning
/// 500 or from an exception the handler caught further in.
/// </summary>
public sealed class ErrorSignalMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ErrorSignal _signal;
    private readonly ILogger<ErrorSignalMiddleware> _logger;

    public ErrorSignalMiddleware(RequestDelegate next, ErrorSignal signal, ILogger<ErrorSignalMiddleware> logger)
    {
        _next = next;
        _signal = signal;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (Exception cause)
        {
            // The exception handler inside normally writes the 500 itself; anything that reaches here
            // escaped it, and still has to be counted and logged.
            _signal.Record(500, context.Request.Path, DateTimeOffset.UtcNow);
            _logger.LogError(cause, "Unhandled exception on {Method} {Path}",
                context.Request.Method, context.Request.Path);
            throw;
        }

        var status = context.Response.StatusCode;
        if (status >= 500)
        {
            _signal.Record(status, context.Request.Path, DateTimeOffset.UtcNow);
            _logger.LogError("Request failed with {Status} on {Method} {Path}",
                status, context.Request.Method, context.Request.Path);
        }
    }
}

/// <summary>What /health/report answers: the shape the watchdog reads.</summary>
public sealed record HealthReport(
    string Status,
    string Commit,
    string Database,
    int ErrorsLast15Minutes,
    int ErrorsLastHour,
    DateTimeOffset? LastErrorAt,
    long UptimeSeconds,
    PhotoCheck Photos,
    SiteProbe Probe);

/// <summary>
/// The last picture check the worker made: how many pictures a listing row names, how many of them
/// the site did not answer 200 for, and when it looked. No paths and no user: a count and a time.
/// </summary>
public sealed record PhotoCheck(int Checked, int Failing, DateTimeOffset? CheckedAt);

/// <summary>
/// What the worker's site probe last found: how many checks it made, how many failed, and when it
/// looked. Information, not a verdict on this route: the probe's own alerting is the mail it sends,
/// and making /health red because the probe could not read /health would be a loop that only ever
/// agrees with itself. The watchdog still sees the number and can act on it.
/// </summary>
public sealed record SiteProbe(int Checked, int Failing, DateTimeOffset? CheckedAt);
