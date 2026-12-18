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
            await _jobs.ExpireListingsAsync(ct),
            await _jobs.ExpireProposalsAsync(ct),
            await _jobs.ProcessOutboxAsync(ct),
            await _jobs.CleanupOrphanedUploadsAsync(ct),
            await _jobs.RollupAdStatsAsync(ct),
            await _jobs.EnsureAdPartitionsAsync(ct),
            await _jobs.HousekeepingAsync(ct)
        };

        foreach (var result in results)
            _logger.LogInformation("job {Job} affected {Affected} {Note}", result.Name, result.Affected, result.Note ?? string.Empty);

        return results;
    }
}
