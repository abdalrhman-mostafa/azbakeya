using Azbakeya.Application.Abstractions;
using Azbakeya.Worker.Jobs;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Worker;

public sealed class WorkerRunner
{
    private readonly WorkerJobs _jobs;
    private readonly ILogger<WorkerRunner> _logger;

    public WorkerRunner(WorkerJobs jobs, ILogger<WorkerRunner> logger)
    {
        _jobs = jobs;
        _logger = logger;
    }

    public async Task<IReadOnlyList<JobResult>> RunAllOnceAsync(CancellationToken ct)
    {
        var results = new List<JobResult>
        {
            await RunJobAsync("expire-listings", _jobs.ExpireListingsAsync, ct),
            await RunJobAsync("expire-reservations", _jobs.ExpireReservationsAsync, ct),
            await RunJobAsync("expire-proposals", _jobs.ExpireProposalsAsync, ct),
            await RunJobAsync("process-outbox", token => _jobs.ProcessOutboxAsync(token), ct),
            await RunJobAsync("cleanup-uploads", token => _jobs.CleanupOrphanedUploadsAsync(token), ct),
            // In from v0.1.30. It was held back while the table still carried rows naming pictures
            // that had gone from the bucket: those rows turned out to be local test data, and
            // production has none, so the first run has nothing to shout about. A failure now names
            // the listing it belongs to, and deleted listings are not counted at all.
            await RunJobAsync("check-listing-photos", token => _jobs.CheckListingPhotosAsync(token), ct),
            // The site probe, so --run-once is still "everything once" rather than everything the
            // loops happen to run minus the new one.
            await RunJobAsync("site-probe", token => _jobs.CheckSiteHealthAsync(token), ct),
            await RunJobAsync("rollup-ad-stats", token => _jobs.RollupAdStatsAsync(token), ct),
            await RunJobAsync("ensure-ad-partitions", _jobs.EnsureAdPartitionsAsync, ct),
            await RunJobAsync("housekeeping", _jobs.HousekeepingAsync, ct)
        };

        foreach (var result in results)
        {
            if (result.Succeeded)
                _logger.LogInformation("job {Job} affected {Affected} skipped {Skipped} {Note}", result.Name, result.Affected, result.Skipped, result.Note ?? string.Empty);
        }

        return results;
    }

    private async Task<JobResult> RunJobAsync(string name, Func<CancellationToken, Task<JobResult>> job, CancellationToken ct)
    {
        try
        {
            return await job(ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "job {Job} failed", name);
            return new JobResult(name, 0, Error: ex.Message);
        }
    }
}
