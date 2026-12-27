using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Storage;
using Dapper;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Azbakeya.Worker.Jobs;

public sealed record JobResult(string Name, int Affected, string? Note = null, string? Error = null, int Skipped = 0)
{
    public bool Succeeded => Error is null;
}

/// <summary>
/// Every job here is idempotent: running it twice in a row leaves the database in the same state
/// and never duplicates a side effect. Jobs that must not double-process rows take row locks with
/// `for update skip locked`, so two workers can run side by side.
/// </summary>
public sealed class WorkerJobs
{
    private readonly IDbConnectionFactory _factory;
    private readonly IObjectStorage _storage;
    private readonly ILogger<WorkerJobs> _logger;
    private readonly IReservationRepository? _reservations;

    public WorkerJobs(IDbConnectionFactory factory, IObjectStorage storage, ILogger<WorkerJobs>? logger = null,
        IReservationRepository? reservations = null)
    {
        _factory = factory;
        _storage = storage;
        _logger = logger ?? NullLogger<WorkerJobs>.Instance;
        _reservations = reservations;
    }

    /// <summary>ACTIVE listings whose expiry has passed become EXPIRED.</summary>
    public async Task<JobResult> ExpireListingsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update catalog.listings
               set status = 'EXPIRED'
             where status = 'ACTIVE' and expires_at is not null and expires_at <= now()
            """);
        return new JobResult("expire-listings", affected);
    }

    /// <summary>
    /// Buyer holds whose twelve hours are up: the reservation EXPIRES, the listing goes back on the
    /// shelf, and the buyer is told. The sweep reads catalog.reservations and nothing else, so a
    /// listing held by an accepted exchange or by the seller's own "Mark reserved" is never touched
    /// by a timer: those holds do not live in that table.
    /// </summary>
    public async Task<JobResult> ExpireReservationsAsync(CancellationToken ct)
    {
        if (_reservations is null)
            return new JobResult("expire-reservations", 0, "reservation sweep is not wired on this host");

        var affected = await _reservations.ExpireDueAsync(ct);
        return new JobResult("expire-reservations", affected);
    }

    /// <summary>PENDING proposals past their expiry become EXPIRED.</summary>
    public async Task<JobResult> ExpireProposalsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update exchange.proposals
               set status = 'EXPIRED'
             where status = 'PENDING' and expires_at is not null and expires_at <= now()
            """);
        return new JobResult("expire-proposals", affected);
    }

    /// <summary>
    /// Processes pending outbox events. Handled events are marked PROCESSED (with processed_at).
    /// Unimplemented event types (e.g. push/email delivery with no provider yet) are marked
    /// SKIPPED (with skipped_at, leaving processed_at NULL) and logged as a warning.
    /// </summary>
    public async Task<JobResult> ProcessOutboxAsync(CancellationToken ct, int batchSize = 100)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var events = (await db.QueryAsync<OutboxRow>("""
            select id as Id, event_type as EventType, aggregate_type as AggregateType, aggregate_id as AggregateId
              from core.outbox_events
             where status = 'PENDING' and processed_at is null
             order by id
             for update skip locked
             limit @batchSize
            """, new { batchSize }, tx)).ToList();

        if (events.Count == 0)
        {
            tx.Commit();
            return new JobResult("process-outbox", 0, "no pending events");
        }

        var handledIds = events.Where(e => HandledEventTypes.Contains(e.EventType)).Select(e => e.Id).ToArray();
        var skipped = events.Where(e => !HandledEventTypes.Contains(e.EventType)).ToList();
        var skippedIds = skipped.Select(e => e.Id).ToArray();

        if (handledIds.Length > 0)
        {
            await db.ExecuteAsync("""
                update core.outbox_events
                   set status = 'PROCESSED', processed_at = now()
                 where id = any(@handledIds)
                """, new { handledIds }, tx);
        }

        if (skippedIds.Length > 0)
        {
            await db.ExecuteAsync("""
                update core.outbox_events
                   set status = 'SKIPPED', skipped_at = now()
                 where id = any(@skippedIds)
                """, new { skippedIds }, tx);
        }

        tx.Commit();

        if (skippedIds.Length > 0)
        {
            var types = string.Join(", ", skipped.Select(e => e.EventType).Distinct(StringComparer.Ordinal).Order());
            _logger.LogWarning("process-outbox skipped {Skipped} event(s) with no delivery handler: {EventTypes}",
                skippedIds.Length, types);
        }

        return new JobResult(
            "process-outbox",
            handledIds.Length,
            skippedIds.Length == 0 ? null : $"{skippedIds.Length} skipped (no delivery handler yet)",
            Skipped: skippedIds.Length);
    }

    /// <summary>
    /// Event types the worker knows how to act on. Push and email delivery are deliberately absent:
    /// no provider is integrated, so those events are marked SKIPPED (never PROCESSED) with a warning.
    /// </summary>
    private static readonly HashSet<string> HandledEventTypes = new(StringComparer.Ordinal)
    {
        "exchange.proposal.created",
        "exchange.proposal.accepted",
        "exchange.proposal.declined",
        "exchange.proposal.countered",
        "exchange.proposal.cancelled",
        "exchange.proposal.completed",
        "listing.expired"
    };

    /// <summary>Deletes bucket objects under listings/ that no photo row references and that are old enough to be abandoned.</summary>
    public async Task<JobResult> CleanupOrphanedUploadsAsync(CancellationToken ct, int olderThanHours = 24)
    {
        if (!_storage.IsConfigured) return new JobResult("cleanup-uploads", 0, "object storage is not configured");

        var cutoff = DateTimeOffset.UtcNow.AddHours(-olderThanHours);
        var objects = await _storage.ListAsync("listings/", ct);

        // The rows hold URLs, and a URL is not a key: the shape of a photo's public address has
        // changed once already (018 rewrote every row from the bucket's host to /api/uploads), and
        // while it was changing this comparison matched nothing and the job deleted objects that
        // listings still pointed at. So each row is reduced to its object key, through the same
        // helper the read path uses, and the keys are what the bucket listing is compared against.
        //
        // Both places a picture is drawn from are read: the photo rows, and the cover a listing
        // carries. A cover can be set without a photo row behind it, and a picture the site shows is
        // never an orphan.
        HashSet<string> referenced;
        using (var db = await _factory.OpenAsync(ct))
        {
            var urls = await db.QueryAsync<string>("""
                select image_url from catalog.listing_photos
                union all
                select cover_url from catalog.listings where cover_url is not null and btrim(cover_url) <> ''
                """);
            referenced = urls
                .Select(url => _storage.ObjectKeyFromUrl(url) ?? url)
                .Where(key => !string.IsNullOrEmpty(key))
                .ToHashSet(StringComparer.Ordinal);
        }

        // A photo is two objects under one stem and the row names only the copy, so the stem is what
        // a row protects. See OrphanSweep: deleting the unnamed original took the named copy with it.
        var protectedStems = OrphanSweep.StemsOf(referenced);

        var deleted = 0;
        foreach (var item in objects)
        {
            if (item.LastModified > cutoff) continue;
            // A key that cannot be read out of a row is never a reason to delete an object, and
            // neither is the other half of a photo a row still points at.
            if (!OrphanSweep.MayDelete(item.Key, referenced, protectedStems)) continue;

            await _storage.DeleteAsync(item.Key, ct);
            deleted++;
        }

        return new JobResult("cleanup-uploads", deleted);
    }

    /// <summary>Core housekeeping from the schema: outbox retention, OTP and session cleanup.</summary>
    public async Task<JobResult> HousekeepingAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<(string Task, long Deleted)>("select task, deleted from core.run_housekeeping()");
        var total = rows.Sum(r => (int)r.Deleted);
        return new JobResult("housekeeping", total, string.Join(", ", rows.Select(r => $"{r.Task}={r.Deleted}")));
    }

    /// <summary>Rolls yesterday's raw ad events into ads.campaign_daily_stats. Safe to re-run: it overwrites the row.</summary>
    public async Task<JobResult> RollupAdStatsAsync(CancellationToken ct, int daysBack = 1)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            insert into ads.campaign_daily_stats (campaign_id, day, impressions, clicks)
            select campaign_id,
                   (now() at time zone 'utc')::date - @daysBack,
                   count(*) filter (where event_type = 1),
                   count(*) filter (where event_type = 2)
              from ads.ad_events
             where created_at >= date_trunc('day', now()) - make_interval(days => @daysBack)
               and created_at <  date_trunc('day', now()) - make_interval(days => @daysBack - 1)
             group by campaign_id
            on conflict (campaign_id, day) do update
               set impressions = excluded.impressions, clicks = excluded.clicks
            """, new { daysBack });
        return new JobResult("rollup-ad-stats", affected);
    }

    /// <summary>Ensures the ad event partitions for this month and the next two exist.</summary>
    public async Task<JobResult> EnsureAdPartitionsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            do $$
            declare m date;
            begin
              for m in select g::date from generate_series(date_trunc('month', now())::date,
                                                           (date_trunc('month', now()) + interval '2 months')::date,
                                                           interval '1 month') g
              loop
                perform ads.create_ad_events_partition(m);
              end loop;
            end $$;
            """);
        return new JobResult("ensure-ad-partitions", 3);
    }

    private sealed class OutboxRow
    {
        public Guid Id { get; init; }
        public string EventType { get; init; } = string.Empty;
        public string AggregateType { get; init; } = string.Empty;
        public Guid? AggregateId { get; init; }
    }
}
