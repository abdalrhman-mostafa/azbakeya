using Azbakeya.Application.Abstractions;
using Azbakeya.Worker.Jobs;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Worker;

/// <summary>
/// Runs the housekeeping jobs on a fixed cadence. Each tick is a full, idempotent pass, so a missed
/// tick (or a restart mid-pass) costs nothing.
/// </summary>
public sealed class Worker : BackgroundService
{
    private readonly WorkerJobs _jobs;
    private readonly ILogger<Worker> _logger;
    private readonly TimeSpan _interval;

    public Worker(WorkerJobs jobs, ILogger<Worker> logger, IConfiguration configuration)
    {
        _jobs = jobs;
        _logger = logger;
        _interval = TimeSpan.FromSeconds(Math.Max(configuration.GetValue("Worker:IntervalSeconds", 60), 10));
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await _jobs.ExpireListingsAsync(stoppingToken);
                await _jobs.ExpireReservationsAsync(stoppingToken);
                await _jobs.ExpireProposalsAsync(stoppingToken);
                await _jobs.ProcessOutboxAsync(stoppingToken);
                await _jobs.CleanupOrphanedUploadsAsync(stoppingToken);
                // Last, and inside the loop that is already running: the probe is the only thing
                // that notices the site itself is down, and a job in this list is a job that runs.
                await _jobs.CheckSiteHealthAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogError(ex, "A worker tick failed; it will be retried on the next tick.");
            }

            try
            {
                await Task.Delay(_interval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}

/// <summary>Daily jobs: stats rollup, partition upkeep and the schema's own housekeeping.</summary>
public sealed class DailyWorker : BackgroundService
{
    private readonly WorkerJobs _jobs;
    private readonly ILogger<DailyWorker> _logger;

    public DailyWorker(WorkerJobs jobs, ILogger<DailyWorker> logger)
    {
        _jobs = jobs;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                // The picture check first: it is the one that notices a cover the site can no
                // longer draw, and it was reachable from the --run-once runner alone for a day,
                // which is the same as not existing.
                await _jobs.CheckListingPhotosAsync(stoppingToken);
                await _jobs.RollupAdStatsAsync(stoppingToken);
                await _jobs.EnsureAdPartitionsAsync(stoppingToken);
                await _jobs.HousekeepingAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogError(ex, "A daily job failed; it will be retried tomorrow.");
            }

            try
            {
                await Task.Delay(TimeSpan.FromHours(24), stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}
