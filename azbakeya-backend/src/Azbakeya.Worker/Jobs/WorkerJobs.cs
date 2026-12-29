using System.Text.Json;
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
    private readonly IFollowerNotices? _followers;
    private readonly IEmailSender? _email;

    public WorkerJobs(IDbConnectionFactory factory, IObjectStorage storage, ILogger<WorkerJobs>? logger = null,
        IReservationRepository? reservations = null, IFollowerNotices? followers = null, IEmailSender? email = null)
    {
        _factory = factory;
        _storage = storage;
        _logger = logger ?? NullLogger<WorkerJobs>.Instance;
        _reservations = reservations;
        _followers = followers;
        _email = email;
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
            select id as Id, event_type as EventType, aggregate_type as AggregateType, aggregate_id as AggregateId,
                   payload::text as Payload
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

        // The follower events are claimed here, inside the same transaction that holds their rows,
        // and delivered after it commits. The claim is what makes a redelivery impossible: a worker
        // that crashes between the two loses that one notice and says so in the log, which is the
        // price of never sending a shop's followers the same book twice. The writes themselves are
        // refreshes keyed on (recipient, type, entity), so even a hand-run delivery cannot stack a
        // second unread row on top of the first.
        var followerEvents = events
            .Where(e => FollowerEventTypes.Contains(e.EventType))
            .ToList();

        var handledIds = events
            .Where(e => HandledEventTypes.Contains(e.EventType) || FollowerEventTypes.Contains(e.EventType))
            .Select(e => e.Id)
            .ToArray();
        var skipped = events.Where(e => !HandledEventTypes.Contains(e.EventType)
                                        && !FollowerEventTypes.Contains(e.EventType)).ToList();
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

        var delivered = 0;
        var undelivered = 0;
        if (followerEvents.Count > 0)
        {
            if (_followers is null)
            {
                // The host has no follower notice service wired: the events are already claimed, so
                // say so loudly rather than pretend they went out.
                _logger.LogError("process-outbox claimed {Count} follower event(s) but this host has no follower " +
                                 "notice service; nothing was delivered.", followerEvents.Count);
                undelivered = followerEvents.Count;
            }
            else
            {
                foreach (var row in followerEvents)
                {
                    try
                    {
                        await DeliverFollowerEventAsync(_followers, row, ct);
                        delivered++;
                    }
                    catch (Exception ex) when (ex is not OperationCanceledException)
                    {
                        undelivered++;
                        _logger.LogError(ex, "process-outbox could not deliver {EventType} for {AggregateId}.",
                            row.EventType, row.AggregateId);
                    }
                }
            }
        }

        var note = new List<string>();
        if (skippedIds.Length > 0) note.Add($"{skippedIds.Length} skipped (no delivery handler yet)");
        if (delivered > 0) note.Add($"{delivered} follower notice(s) sent");
        if (undelivered > 0) note.Add($"{undelivered} follower notice(s) failed");

        return new JobResult(
            "process-outbox",
            handledIds.Length,
            note.Count == 0 ? null : string.Join(", ", note),
            Skipped: skippedIds.Length);
    }

    /// <summary>
    /// One follower event, delivered. The payload is what the request wrote: the seller, the book
    /// (or how many books an import brought), and the title the notice quotes.
    /// </summary>
    private static async Task DeliverFollowerEventAsync(IFollowerNotices followers, OutboxRow row,
        CancellationToken ct)
    {
        if (row.EventType == OutboxEventTypes.ListingPublished && row.AggregateId is null)
            throw new InvalidOperationException("A listing.published event has no listing id.");

        using var payload = JsonDocument.Parse(string.IsNullOrWhiteSpace(row.Payload) ? "{}" : row.Payload);

        if (!payload.RootElement.TryGetProperty("sellerId", out var sellerElement)
            || !Guid.TryParse(sellerElement.GetString(), out var sellerId))
            throw new InvalidOperationException($"An event of type {row.EventType} has no seller id in its payload.");

        switch (row.EventType)
        {
            case OutboxEventTypes.ListingPublished:
                var title = payload.RootElement.TryGetProperty("title", out var name) ? name.GetString() ?? "" : "";
                await followers.ListingPublishedAsync(sellerId, row.AggregateId!.Value, title, ct);
                break;

            case OutboxEventTypes.ListingsImported:
                var count = payload.RootElement.TryGetProperty("count", out var number) && number.TryGetInt32(out var value)
                    ? value
                    : 0;
                await followers.ListingsImportedAsync(sellerId, count, ct);
                break;
        }
    }

    /// <summary>
    /// Event types the worker knows how to act on. Push and email delivery are deliberately absent:
    /// no provider is integrated, so those events are marked SKIPPED (never PROCESSED) with a warning.
    /// </summary>
    /// <summary>
    /// The events that reach a shop's followers. They are delivered by this worker rather than in
    /// the request that caused them: a shop with two thousand followers must not make the seller
    /// wait while two thousand rows and pushes go out, and a slow push service must never be the
    /// reason publishing a book fails.
    /// </summary>
    private static readonly HashSet<string> FollowerEventTypes = new(StringComparer.Ordinal)
    {
        OutboxEventTypes.ListingPublished,
        OutboxEventTypes.ListingsImported
    };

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

    /// <summary>
    /// Deletes bucket objects under listings/ that no photo row references and that are old enough to
    /// be abandoned.
    ///
    /// Three days, not one. The only copy of a photo besides the bucket is the nightly archive, and
    /// that run can be late (GitHub's scheduler has fired it anywhere between 02:17 and 16:04 UTC) or
    /// skip the archive entirely when the bucket is over its size limit or the host is short of disk.
    /// At 24 hours one missed night was enough for an object to be deleted before any archive held
    /// it; at 72 it takes three in a row, and an upload nothing points at costs nothing to leave
    /// there meanwhile.
    /// </summary>
    public async Task<JobResult> CleanupOrphanedUploadsAsync(CancellationToken ct, int olderThanHours = 72)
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

    /// <summary>
    /// How often the picture check runs. A day is the point of it: a deletion has to surface on its
    /// own, not when a seller scrolls past the gap.
    /// </summary>
    private static readonly TimeSpan PhotoCheckInterval = TimeSpan.FromHours(24);

    /// <summary>One client for the check: a connection per picture would be a hundred handshakes a day.</summary>
    private static readonly HttpClient Site = new() { Timeout = TimeSpan.FromSeconds(20) };

    /// <summary>
    /// Fetches every picture a live listing row names from the site itself, and records the answer
    /// in core.content_checks, which /health/report reads and the watchdog watches.
    ///
    /// The read route answers 404 when the object is gone from the bucket, so a non-200 here is a
    /// cover the page cannot draw. That is the failure of 2026-12-27: the objects went, the rows
    /// stayed, and nothing said so for hours.
    /// </summary>
    public async Task<JobResult> CheckListingPhotosAsync(CancellationToken ct, TimeSpan? interval = null, string? siteBase = null)
    {
        var every = interval ?? PhotoCheckInterval;
        var site = (siteBase ?? Environment.GetEnvironmentVariable("SITE_BASE_URL") ?? "https://azbakeya.com").TrimEnd('/');

        using var db = await _factory.OpenAsync(ct);

        var last = await db.QuerySingleOrDefaultAsync<DateTimeOffset?>(
            "select checked_at from core.content_checks where name = @name", new { name = "listing-photos" });
        if (last is { } at && DateTimeOffset.UtcNow - at < every)
            return new JobResult("check-listing-photos", 0,
                $"checked {(int)(DateTimeOffset.UtcNow - at).TotalMinutes} minute(s) ago");

        // Every picture a row names, with the listing it belongs to. The listing travels with the
        // url because a failure has to say which page it is about: "a picture is missing" sends
        // nobody anywhere, and the whole point of this check is that somebody can act on it.
        //
        // Deleted listings are left out. Their rows stay behind after a soft delete, nothing on the
        // site draws them, and counting them would keep the report red over pictures no visitor can
        // reach. Sold, draft and hidden listings are counted: each of those can come back, and the
        // failure names the listing and its status so it is clear which one is waiting.
        var urls = (await db.QueryAsync<(string Url, Guid ListingId, string Status)>("""
            select distinct on (u) u as Url, l.id as ListingId, l.status::text as Status
              from (
                select image_url as u, listing_id from catalog.listing_photos
                union all
                select cover_url as u, id from catalog.listings
                 where cover_url is not null and btrim(cover_url) <> ''
              ) s
              join catalog.listings l on l.id = s.listing_id
             where s.u like '/api/uploads/%' and l.deleted_at is null
             order by u
            """)).ToList();

        var failing = new List<string>();
        foreach (var row in urls)
        {
            if (ct.IsCancellationRequested) break;
            var code = await StatusOfAsync(site + row.Url, ct);
            if (code != 200) failing.Add($"{row.Url} {code} on listing {row.ListingId} ({row.Status})");
        }

        await db.ExecuteAsync("""
            insert into core.content_checks (name, checked_at, checked, failing, sample)
            values (@name, now(), @checked, @failing, @sample)
            on conflict (name) do update
               set checked_at = now(), checked = excluded.checked,
                   failing = excluded.failing, sample = excluded.sample
            """, new
        {
            name = "listing-photos",
            @checked = urls.Count,
            failing = failing.Count,
            sample = failing.Count == 0 ? null : string.Join(" ", failing.Take(3))
        });

        return new JobResult("check-listing-photos", failing.Count, failing.Count == 0
            ? $"{urls.Count} picture(s) answered 200"
            : $"{failing.Count} of {urls.Count} did not: {string.Join("; ", failing.Take(3))}");
    }

    /// <summary>
    /// The status the site answers for one address, or 0 when it could not be asked at all. A watch
    /// key travels with the request when one is given: /health/report answers 404 without it, which
    /// is the difference between "the report is broken" and "we are not allowed to read it".
    /// </summary>
    private static async Task<int> StatusOfAsync(string url, CancellationToken ct, string? watchKey = null)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            if (!string.IsNullOrWhiteSpace(watchKey)) request.Headers.Add("X-Watch-Key", watchKey);
            using var response = await Site.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            return (int)response.StatusCode;
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            // A site that cannot answer is not a site serving the picture. Counted as a failure.
            return 0;
        }
    }

    /// <summary>How often the site is asked what a visitor would ask. Ten minutes, which the watchdog cannot give us.</summary>
    private static readonly TimeSpan SiteProbeInterval = TimeSpan.FromMinutes(10);

    /// <summary>
    /// Who hears when the site stops answering. His own address unless the deployment names another,
    /// so a probe that has never run before still has somewhere to report.
    /// </summary>
    public const string DefaultAlertAddress = "abdalrhmanmostafa748@gmail.com";

    /// <summary>
    /// Asks the site the questions a visitor's browser asks, from inside the deployment, every ten
    /// minutes, and mails once when the answer changes.
    ///
    /// The GitHub watchdog is the other line and it is not enough alone: its schedule has dropped
    /// runs for two hours at a stretch, so a site that fell over in between had nobody watching.
    /// This runs on the worker that is already alive, writes its verdict to core.content_checks
    /// where /health/report reads it, and keeps the last verdict in core.site_alerts so a steady
    /// state is silent: one mail when it breaks, one when it comes back, nothing in between.
    /// </summary>
    public async Task<JobResult> CheckSiteHealthAsync(CancellationToken ct, TimeSpan? interval = null,
        string? siteBase = null)
    {
        var every = interval ?? SiteProbeInterval;
        var site = (siteBase ?? Environment.GetEnvironmentVariable("SITE_BASE_URL") ?? "https://azbakeya.com").TrimEnd('/');

        using var db = await _factory.OpenAsync(ct);

        var last = await db.QuerySingleOrDefaultAsync<DateTimeOffset?>(
            "select checked_at from core.content_checks where name = @name", new { name = "site-probe" });
        if (last is { } at && DateTimeOffset.UtcNow - at < every)
            return new JobResult("site-probe", 0,
                $"checked {(int)(DateTimeOffset.UtcNow - at).TotalMinutes} minute(s) ago");

        var failures = new List<string>();
        var checks = 0;

        // The database, from the process that would have to use it.
        checks++;
        try
        {
            if (!await db.ExecuteScalarAsync<bool>("select 1 = 1")) failures.Add("database answered no");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            failures.Add($"database: {ex.GetType().Name}");
        }

        // The pages a visitor opens first, and the one an account needs.
        foreach (var path in new[] { "/", "/browse", "/login" })
        {
            checks++;
            var code = await StatusOfAsync(site + path, ct);
            if (code != 200) failures.Add($"{path} answered {code}");
        }

        // And the report the watchdog reads, with the key it reads it with: a key that stopped
        // working is the watchdog going blind, which is the blind spot this probe exists to cover.
        // A missing key is therefore a failure and not a quiet skip.
        var watchKey = Environment.GetEnvironmentVariable("WATCH_KEY") ?? "";
        checks++;
        if (string.IsNullOrWhiteSpace(watchKey))
        {
            failures.Add("/health/report not checked: WATCH_KEY is not set");
        }
        else
        {
            var code = await StatusOfAsync(site + "/health/report", ct, watchKey);
            if (code != 200) failures.Add($"/health/report answered {code}");
        }

        var state = failures.Count == 0 ? "ok" : "degraded";
        var sample = failures.Count == 0 ? null : string.Join("; ", failures.Take(4));

        await db.ExecuteAsync("""
            insert into core.content_checks (name, checked_at, checked, failing, sample)
            values (@name, now(), @checked, @failing, @sample)
            on conflict (name) do update
               set checked_at = now(), checked = excluded.checked,
                   failing = excluded.failing, sample = excluded.sample
            """, new { name = "site-probe", @checked = checks, failing = failures.Count, sample });

        // The last verdict. A steady state is the normal case and says nothing to anybody, and a
        // first run that finds everything fine says nothing either: it has nothing to announce, and
        // "all is well" arriving once at deploy time is noise rather than news. Only a change earns
        // a mail - into a failure, or out of one.
        var previous = await db.QuerySingleOrDefaultAsync<string>(
            "select state from core.site_alerts where name = @name", new { name = "site-probe" });

        var announce = state == "degraded" ? previous != "degraded" : previous == "degraded";
        if (!announce)
        {
            await db.ExecuteAsync("""
                insert into core.site_alerts (name, state, opened_at, last_sent_at, note)
                values (@name, @state, case when @state = 'degraded' then now() else null end, null, @note)
                on conflict (name) do update
                   set state = excluded.state,
                       opened_at = case when excluded.state = 'degraded'
                                        then coalesce(core.site_alerts.opened_at, now())
                                        else core.site_alerts.opened_at end,
                       note = excluded.note
                """, new { name = "site-probe", state, note = sample });

            return new JobResult("site-probe", failures.Count,
                state == "ok"
                    ? (previous is null ? "ok, first run" : "ok, unchanged")
                    : $"degraded, unchanged: {sample}");
        }

        await db.ExecuteAsync("""
            insert into core.site_alerts (name, state, opened_at, last_sent_at, note)
            values (@name, @state, case when @state = 'degraded' then now() else null end, now(), @note)
            on conflict (name) do update
               set state = excluded.state,
                   opened_at = case when excluded.state = 'degraded' then now() else core.site_alerts.opened_at end,
                   last_sent_at = now(),
                   note = excluded.note
            """, new { name = "site-probe", state, note = sample });

        await SendSiteAlertAsync(state, site, failures, ct);

        return new JobResult("site-probe", failures.Count,
            state == "ok" ? "recovered; one mail sent" : $"degraded; one mail sent: {sample}");
    }

    /// <summary>
    /// The one mail a change of state earns. A mail that fails is logged and swallowed: the row in
    /// core.site_alerts already carries the verdict, and a probe that threw because the mail server
    /// was down would take the rest of the tick with it.
    /// </summary>
    private async Task SendSiteAlertAsync(string state, string site, IReadOnlyList<string> failures,
        CancellationToken ct)
    {
        if (_email is null) return;

        var to = Environment.GetEnvironmentVariable("HEALTH_ALERT_TO");
        if (string.IsNullOrWhiteSpace(to)) to = DefaultAlertAddress;

        var when = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd HH:mm 'UTC'");
        var subject = state == "ok" ? "Azbakeya is answering again" : "Azbakeya is not answering right";
        var body = state == "ok"
            ? $"{site} answered every check at {when}. This is the recovery notice; the next one comes only if it fails again."
            : $"{site} failed {failures.Count} check(s) at {when}:\n\n  {string.Join("\n  ", failures)}\n\nSent once, when the site changes state - not on every run.";

        try
        {
            await _email.SendAsync(new EmailMessage(to, subject, body), ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "The site probe could not mail its {State} notice to {To}.", state, to);
        }
    }

    /// <summary>Core housekeeping from the schema: outbox retention, OTP and session cleanup.</summary>
    public async Task<JobResult> HousekeepingAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<(string Task, long Deleted)>("select task, deleted from core.run_housekeeping()");

        // Page views live ninety days and no longer. A table that only grows is a table that costs
        // money for numbers nobody will look at again.
        var views = await db.ExecuteAsync(
            "delete from core.page_views where viewed_at < now() - interval '90 days'");

        var total = rows.Sum(r => (int)r.Deleted) + views;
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
        public string Payload { get; init; } = "{}";
    }
}
