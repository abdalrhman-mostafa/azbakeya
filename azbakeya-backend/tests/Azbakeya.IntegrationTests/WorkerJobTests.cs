using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Storage;
using Azbakeya.Worker.Jobs;
using Microsoft.Extensions.Configuration;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

// The picture check writes the row /health/report reads, so it and the health test must not overlap:
// a run of one in the middle of the other would answer 503 for a healthy site.
[Collection("serial-content-checks")]
public class WorkerJobTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public WorkerJobTests(ApiFactory factory) => _factory = factory;

    private static IConfiguration Configuration() =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Postgres"] = ConnectionString
            })
            .Build();

    private static WorkerJobs Jobs() =>
        new WorkerJobs(new NpgsqlConnectionFactory(Configuration()), new UnconfiguredStorage());

    private static async Task ExecuteAsync(string sql, object? parameters = null)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        if (parameters is not null)
        {
            foreach (var property in parameters.GetType().GetProperties())
                command.Parameters.AddWithValue(property.Name, property.GetValue(parameters)!);
        }
        await command.ExecuteNonQueryAsync();
    }

    private static async Task<T> ScalarAsync<T>(string sql, object? parameters = null)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        if (parameters is not null)
        {
            foreach (var property in parameters.GetType().GetProperties())
                command.Parameters.AddWithValue(property.Name, property.GetValue(parameters)!);
        }
        return (T)(await command.ExecuteScalarAsync())!;
    }

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"wk-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Worker Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        // Posting a listing or opening a conversation needs a confirmed address. This is the
        // state the verification link leaves behind, set directly so no test waits on mail.
        await ApiFactory.MarkEmailVerifiedAsync(email);
        return client;
    }

    private static async Task<string> CsrfAsync(HttpClient client) =>
        (await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>())
        .GetProperty("csrfToken").GetString()!;

    private static async Task<Guid> ListingAsync(HttpClient client, string title, string listingType = "EXCHANGE")
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType,
                condition = "GOOD",
                priceEgp = listingType == "EXCHANGE" ? (decimal?)null : 100m,
                quantity = 1,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = Guid.Parse((await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("listing").GetProperty("id").GetString()!);
        await ListingPublish.PublishAsync(client, id);
        return id;
    }

    [Fact]
    public async Task Expired_Listings_Are_Marked_Expired_And_Re_Runs_Are_Idempotent()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب منتهي", "SALE");
        await ExecuteAsync("update catalog.listings set expires_at = now() - interval '1 hour' where id = @Id",
            new { Id = listingId });

        var jobs = Jobs();
        var first = await jobs.ExpireListingsAsync(CancellationToken.None);
        var second = await jobs.ExpireListingsAsync(CancellationToken.None);

        Assert.True(first.Affected >= 1);
        Assert.Equal(0, second.Affected);
        Assert.Equal("EXPIRED", await ScalarAsync<string>(
            "select status from catalog.listings where id = @Id", new { Id = listingId }));
    }

    [Fact]
    public async Task Expired_Proposals_Are_Marked_Expired()
    {
        var seller = await SignedInAsync(_factory);
        var target = await ListingAsync(seller, "هدف منتهي");
        var buyer = await SignedInAsync(_factory);
        var offered = await ListingAsync(buyer, "عرض منتهي");

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/exchange/proposals")
        {
            Content = JsonContent.Create(new
            {
                targetListingId = target, offeredListingIds = new[] { offered }, cashDifferenceEgp = 0m
            })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(buyer));
        var created = await buyer.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var proposalId = (await created.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("proposal").GetProperty("id").GetString();

        await ExecuteAsync("update exchange.proposals set expires_at = now() - interval '1 hour' where id = @Id",
            new { Id = Guid.Parse(proposalId!) });

        var result = await Jobs().ExpireProposalsAsync(CancellationToken.None);
        Assert.True(result.Affected >= 1);
        Assert.Equal("EXPIRED", await ScalarAsync<string>(
            "select status from exchange.proposals where id = @Id", new { Id = Guid.Parse(proposalId!) }));
    }

    [Fact]
    public async Task Outbox_Drains_Handled_And_Marks_Unhandled_As_Skipped()
    {
        var jobs = Jobs();

        // Publishing a book writes an event, so every other test that publishes one - in this class
        // or running beside it - leaves a row here. The drain takes a batch at a time, so whatever
        // is already pending is cleared first: this test needs its own two rows inside the batch it
        // reads, not behind a queue of other tests' publications.
        await DrainBacklogAsync(jobs);

        // This test makes its own events rather than leaning on the table being empty. Every test in
        // this project shares one database, so "the outbox is empty right now" is a fact about the
        // other tests, not a fixture this one can depend on.
        var skippedType = $"push.send.{Guid.NewGuid():N}";
        await ExecuteAsync("""
            insert into core.outbox_events (event_type, aggregate_type, payload)
            values (@skippedType, 'notification', '{}'::jsonb)
            """, new { skippedType });

        await ExecuteAsync("""
            insert into core.outbox_events (event_type, aggregate_type, payload)
            values ('listing.expired', 'listing', '{}'::jsonb)
            """);

        var first = await jobs.ProcessOutboxAsync(CancellationToken.None);
        Assert.True(first.Affected >= 1);
        Assert.True(first.Skipped >= 1);
        Assert.Contains("skipped", first.Note);

        // Unimplemented push/email events must be marked SKIPPED with processed_at left NULL.
        var skippedRow = await ScalarAsync<long>(
            "select count(*) from core.outbox_events where event_type = @skippedType and status = 'SKIPPED' and processed_at is null and skipped_at is not null",
            new { skippedType });
        Assert.Equal(1L, skippedRow);

        // Handled events must be marked PROCESSED with processed_at set.
        var processedRow = await ScalarAsync<long>(
            "select count(*) from core.outbox_events where event_type = 'listing.expired' and status = 'PROCESSED' and processed_at is not null");
        Assert.True(processedRow >= 1L);

        // Idempotence: a second pass does not re-pick SKIPPED or PROCESSED rows.
        var pending = await PendingIdsAsync();
        await jobs.ProcessOutboxAsync(CancellationToken.None);
        foreach (var id in pending)
        {
            var still = await ScalarAsync<long>(
                "select count(*) from core.outbox_events where id = @id and status = 'PENDING'",
                new { id });
            Assert.Equal(0L, still);
        }
    }

    /// <summary>Whatever is already pending, drained in batches until there is nothing left.</summary>
    private static async Task DrainBacklogAsync(WorkerJobs jobs)
    {
        for (var pass = 0; pass < 20; pass++)
        {
            if ((await PendingIdsAsync()).Count == 0) return;
            await jobs.ProcessOutboxAsync(CancellationToken.None);
        }
    }

    private static async Task<IReadOnlyList<Guid>> PendingIdsAsync()
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "select id from core.outbox_events where status = 'PENDING' limit 100", connection);
        var ids = new List<Guid>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync()) ids.Add(reader.GetGuid(0));
        return ids;
    }

    [Fact]
    public async Task Housekeeping_And_Partitions_Run_Cleanly()
    {
        var jobs = Jobs();
        var partitions = await jobs.EnsureAdPartitionsAsync(CancellationToken.None);
        var housekeeping = await jobs.HousekeepingAsync(CancellationToken.None);
        var rollup = await jobs.RollupAdStatsAsync(CancellationToken.None);

        Assert.Equal(3, partitions.Affected);
        Assert.NotNull(housekeeping.Note);
        Assert.True(rollup.Affected >= 0);
    }

    [Fact]
    public async Task Upload_Cleanup_Skips_Work_When_Storage_Is_Not_Configured()
    {
        var result = await Jobs().CleanupOrphanedUploadsAsync(CancellationToken.None);
        Assert.Equal(0, result.Affected);
        Assert.Contains("not configured", result.Note);
    }

    [Fact]
    public async Task Upload_Cleanup_Keeps_The_Original_Of_A_Photo_A_Row_Still_Names()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب بصورة محفوظة", "SALE");

        // A photo is two objects under one stem, and the row names the copy the site serves. The
        // original beside it is named by nothing, which is how every cover older than a day used to
        // be deleted: the original was swept, and a delete takes the whole stem with it.
        var stem = $"listings/{listingId:N}/{Guid.NewGuid():N}";
        var copy = $"{stem}.webp";
        var original = $"{stem}.jpg";
        await ExecuteAsync(
            "insert into catalog.listing_photos (listing_id, image_url, sort_order) values (@Id, @Url, 90)",
            new { Id = listingId, Url = $"/api/uploads/{copy}" });

        // An upload nobody confirmed: the case the sweep exists for.
        var abandoned = $"listings/{listingId:N}/{Guid.NewGuid():N}.jpg";
        var storage = new MemoryStorage(original, copy, abandoned);
        var jobs = new WorkerJobs(new NpgsqlConnectionFactory(Configuration()), storage);

        var result = await jobs.CleanupOrphanedUploadsAsync(CancellationToken.None);

        Assert.Equal(1, result.Affected);
        Assert.True(storage.Holds(original));
        Assert.True(storage.Holds(copy));
        Assert.False(storage.Holds(abandoned));

        // The listing and its photo row go with the test. A row left naming a picture the site
        // cannot serve is what turns the picture check red on a machine that is perfectly fine.
        await ExecuteAsync("delete from catalog.listings where id = @Id", new { Id = listingId });
    }

    [Fact]
    public async Task Photo_Check_Records_What_The_Site_Answered()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب بصورة ناقصة", "SALE");

        // A row naming a picture the site cannot serve: the failure of 2026-12-27, when the objects
        // went and the rows stayed and nothing said so.
        var url = $"/api/uploads/listings/{listingId:N}/{Guid.NewGuid():N}.webp";
        await ExecuteAsync(
            "insert into catalog.listing_photos (listing_id, image_url, sort_order) values (@Id, @Url, 91)",
            new { Id = listingId, Url = url });

        // The test host answers every /api/uploads route with 404: it has no object storage.
        var site = _factory.CreateClient().BaseAddress!.ToString().TrimEnd('/');
        var result = await Jobs().CheckListingPhotosAsync(CancellationToken.None, TimeSpan.Zero, site);

        Assert.True(result.Affected >= 1);
        Assert.Contains(url, result.Note);
        // A failure says which listing it is about: "a picture is missing" sends nobody anywhere.
        Assert.Contains(listingId.ToString(), result.Note);

        var failing = await ScalarAsync<int>("select failing from core.content_checks where name = 'listing-photos'");
        Assert.True(failing >= 1);

        // Put the table back as it was: a row left saying "something fails" would turn the health
        // answer of every test after this one red, which is exactly the mistake this test guards.
        // The listing goes too, and its photo rows with it: a listing left behind keeps a picture
        // row that answers 404, which is the same red report by another route.
        await ExecuteAsync("delete from catalog.listings where id = @Id", new { Id = listingId });
        await ExecuteAsync("delete from core.content_checks where name = 'listing-photos'");
    }

    [Fact]
    public async Task Viewing_A_Listing_Counts_One_Row_Per_Day()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب مشاهد", "SALE");
        var before = await ScalarAsync<long>(
            "select coalesce(sum(views),0) from catalog.listing_daily_views where listing_id = @Id",
            new { Id = listingId });

        await seller.GetAsync($"/api/listings/{listingId}");
        await seller.GetAsync($"/api/listings/{listingId}");

        var after = await ScalarAsync<long>(
            "select coalesce(sum(views),0) from catalog.listing_daily_views where listing_id = @Id",
            new { Id = listingId });

        // The same reader twice is one view: a refresh is not a second reader.
        Assert.Equal(before + 1, after);
    }

    [Fact]
    public async Task Contact_Click_Is_Recorded_For_Logged_In_Viewers_Only()
    {
        var seller = await SignedInAsync(_factory);
        var listingId = await ListingAsync(seller, "كتاب تواصل", "SALE");
        var viewer = await SignedInAsync(_factory);

        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{listingId}/contact-click")
        {
            Content = JsonContent.Create(new { channel = "WHATSAPP" })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(viewer));
        Assert.Equal(HttpStatusCode.NoContent, (await viewer.SendAsync(request)).StatusCode);

        Assert.Equal(1L, await ScalarAsync<long>(
            "select count(*) from chat.external_contact_clicks where listing_id = @Id", new { Id = listingId }));

        var anonymous = _factory.CreateClient();
        var blocked = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{listingId}/contact-click")
        {
            Content = JsonContent.Create(new { channel = "WHATSAPP" })
        };
        blocked.Headers.Add("X-CSRF-Token", await CsrfAsync(anonymous));
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.SendAsync(blocked)).StatusCode);
    }

    /// <summary>
    /// Publishing writes the event the followers are told about, with the shop and the book in it.
    ///
    /// Read on its own rather than by draining the outbox: the outbox is one table for the whole
    /// database, so a drain here also takes every other test class's events. What belongs to this
    /// test is the row the publish writes, and that is what it reads - then removes, so the queue
    /// other tests drain does not grow by one per run.
    /// </summary>
    [Fact]
    public async Task Publishing_A_Book_Writes_The_Event_The_Shops_Followers_Hear_About()
    {
        var (shop, shopId) = await ShopAsync(_factory);
        var listingId = await ListingAsync(shop, "كتاب للمتابعين", "SALE");

        var payload = await ScalarAsync<string>("""
            select payload::text from core.outbox_events
             where event_type = 'listing.published' and aggregate_id = @listingId
            """, new { listingId });
        Assert.NotNull(payload);

        using var document = JsonDocument.Parse(payload!);
        Assert.Equal(shopId, Guid.Parse(document.RootElement.GetProperty("sellerId").GetString()!));
        Assert.Equal(listingId, Guid.Parse(document.RootElement.GetProperty("listingId").GetString()!));
        Assert.Equal("كتاب للمتابعين", document.RootElement.GetProperty("title").GetString());

        await ExecuteAsync("""
            delete from core.outbox_events
             where event_type = 'listing.published' and aggregate_id = @listingId
            """, new { listingId });
    }

    /// <summary>
    /// Who the notice is for: the readers who follow the shop, minus the ones who turned the new-book
    /// switch off. A reader with no preferences row has never touched a switch and is on, because
    /// following the shop is what asked for the notice.
    ///
    /// The list is read straight from the repository rather than by sending a notice, because the
    /// recipients are the whole rule: everything after it is one row and one push per name on it.
    /// </summary>
    [Fact]
    public async Task Only_Followers_Who_Left_The_New_Book_Switch_On_Are_Listed()
    {
        var (_, shopId) = await ShopAsync(_factory);
        var (reader, readerId) = await ReaderAsync(_factory);
        var (quiet, quietId) = await ReaderAsync(_factory);
        await ReaderAsync(_factory); // never follows the shop

        await FollowAsync(reader, shopId);
        await FollowAsync(quiet, shopId);
        await ExecuteAsync("""
            insert into notifications.preferences (user_id, new_listing_enabled)
            values (@quietId, false)
            on conflict (user_id) do update set new_listing_enabled = false
            """, new { quietId });

        var config = Configuration();
        var stores = new BookstoreRepository(new NpgsqlConnectionFactory(config), config);
        var listed = await stores.ListNewBookFollowersAsync(shopId, CancellationToken.None);

        Assert.Equal(new[] { readerId }, listed.ToArray());
    }

    /* ------------------------------------------------- the shop's followers, end to end */

    private static async Task<(HttpClient Client, Guid Id)> RegisterAsync(ApiFactory factory, string accountType)
    {
        var client = factory.CreateClient();
        var email = $"wk-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Worker Tester",
            email,
            password = "Passw0rd1",
            accountType,
            storeName = accountType == "BOOKSTORE" ? "مكتبة الإشعار" : null,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<(HttpClient Client, Guid Id)> ShopAsync(ApiFactory factory)
    {
        var (client, id) = await RegisterAsync(factory, "BOOKSTORE");
        var request = new HttpRequestMessage(HttpMethod.Put, "/api/bookstores/me")
        {
            Content = JsonContent.Create(new { storeName = "مكتبة الإشعار" })
        };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var saved = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        return (client, id);
    }

    private static Task<(HttpClient Client, Guid Id)> ReaderAsync(ApiFactory factory) =>
        RegisterAsync(factory, "INDIVIDUAL");

    private static async Task FollowAsync(HttpClient client, Guid storeId)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, $"/api/bookstores/{storeId}/follow");
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        var response = await client.SendAsync(request);
        Assert.True(response.IsSuccessStatusCode, $"follow answered {(int)response.StatusCode}");
    }

    /* ------------------------------------------------- the site probe, and the loops that run it */

    private sealed class RecordingEmailSender : IEmailSender
    {
        public List<EmailMessage> Sent { get; } = new();

        public Task SendAsync(EmailMessage message, CancellationToken ct)
        {
            Sent.Add(message);
            return Task.CompletedTask;
        }
    }

    private static int FreePort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    /// <summary>A site that answers 200 everywhere, including the report when the key is right.</summary>
    private static async Task<(HttpListener Listener, string Base)> LiveSiteAsync(string watchKey)
    {
        var port = FreePort();
        var listener = new HttpListener();
        listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        listener.Start();

        _ = Task.Run(async () =>
        {
            while (listener.IsListening)
            {
                HttpListenerContext context;
                try { context = await listener.GetContextAsync(); }
                catch { return; }

                var report = context.Request.Url!.AbsolutePath == "/health/report";
                var authorised = !report || context.Request.Headers["X-Watch-Key"] == watchKey;
                context.Response.StatusCode = authorised ? 200 : 404;
                context.Response.Close();
            }
        });

        await Task.Yield();
        return (listener, $"http://127.0.0.1:{port}");
    }

    /// <summary>
    /// The probe speaks only when the answer changes: one mail when the site breaks, silence while
    /// it stays broken, one more when it comes back. A probe that mailed every ten minutes would be
    /// turned off within the hour, which is the failure mode of every alert anybody ignores.
    ///
    /// It is pointed at a listener this test owns and at a port nothing listens on, so the "site is
    /// down" half is real rather than simulated.
    /// </summary>
    [Fact]
    public async Task The_Site_Probe_Mails_Once_When_The_Site_Breaks_And_Once_When_It_Comes_Back()
    {
        const string watchKey = "test-watch-key";
        var previousKey = Environment.GetEnvironmentVariable("WATCH_KEY");
        Environment.SetEnvironmentVariable("WATCH_KEY", watchKey);

        // The API host is what applies the migrations, and this test reads a table one of them
        // creates - the same way a deployed worker waits for the API before it starts.
        using var api = _factory.CreateClient();

        // The verdict survives between runs by design, so the test starts from no verdict at all.
        await ExecuteAsync("delete from core.site_alerts where name = 'site-probe'");
        await ExecuteAsync("delete from core.content_checks where name = 'site-probe'");

        var (site, baseUrl) = await LiveSiteAsync(watchKey);
        var deadUrl = $"http://127.0.0.1:{FreePort()}";
        var mail = new RecordingEmailSender();

        try
        {
            var jobs = new WorkerJobs(new NpgsqlConnectionFactory(Configuration()), new UnconfiguredStorage(),
                email: mail);

            // A healthy site: one row, no mail, no noise.
            var healthy = await jobs.CheckSiteHealthAsync(CancellationToken.None, TimeSpan.Zero, baseUrl);
            Assert.Equal(0, healthy.Affected);
            Assert.Empty(mail.Sent);
            var checkedRows = await ScalarAsync<int>(
                "select checked from core.content_checks where name = 'site-probe'");
            Assert.Equal(5, checkedRows);

            // The site stops answering. One mail, and it says what failed.
            var down = await jobs.CheckSiteHealthAsync(CancellationToken.None, TimeSpan.Zero, deadUrl);
            Assert.True(down.Affected > 0, "a port nothing listens on has to count as a failure");
            Assert.Single(mail.Sent);
            Assert.Equal("Azbakeya is not answering right", mail.Sent[0].Subject);
            Assert.Equal(WorkerJobs.DefaultAlertAddress, mail.Sent[0].To);
            Assert.Contains("/browse answered 0", mail.Sent[0].TextBody);

            // Still down: nothing more is said.
            await jobs.CheckSiteHealthAsync(CancellationToken.None, TimeSpan.Zero, deadUrl);
            Assert.Single(mail.Sent);

            // And it comes back: one recovery mail, not a repeat of the failure.
            var back = await jobs.CheckSiteHealthAsync(CancellationToken.None, TimeSpan.Zero, baseUrl);
            Assert.Equal(0, back.Affected);
            Assert.Equal(2, mail.Sent.Count);
            Assert.Equal("Azbakeya is answering again", mail.Sent[1].Subject);

            // A fourth run in the same state says nothing at all.
            await jobs.CheckSiteHealthAsync(CancellationToken.None, TimeSpan.Zero, baseUrl);
            Assert.Equal(2, mail.Sent.Count);

            var state = await ScalarAsync<string>(
                "select state from core.site_alerts where name = 'site-probe'");
            Assert.Equal("ok", state);
        }
        finally
        {
            site.Stop();
            site.Close();
            Environment.SetEnvironmentVariable("WATCH_KEY", previousKey);
            await ExecuteAsync("delete from core.site_alerts where name = 'site-probe'");
            await ExecuteAsync("delete from core.content_checks where name = 'site-probe'");
        }
    }

    /// <summary>
    /// Every job on the worker has to be reachable from a loop that actually runs. The picture check
    /// was not: it lived on WorkerJobs and was called only from the --run-once runner, so it shipped,
    /// deployed, and did nothing for a day while the site was watched by hand. This is the guard
    /// against the second time: a public job method with no caller in the daemon fails the build.
    /// </summary>
    [Fact]
    public void Every_Worker_Job_Is_Reachable_From_A_Loop_That_Runs()
    {
        var daemon = DaemonSource();
        var jobs = typeof(WorkerJobs)
            .GetMethods(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance)
            .Where(method => method.ReturnType == typeof(Task<JobResult>))
            .Select(method => method.Name)
            .ToList();

        Assert.NotEmpty(jobs);
        var orphans = jobs.Where(name => !daemon.Contains($"_jobs.{name}(", StringComparison.Ordinal)).ToList();
        Assert.True(orphans.Count == 0,
            "these jobs are on WorkerJobs but no daemon loop calls them, so production never runs " +
            $"them: {string.Join(", ", orphans)}");
    }

    /// <summary>The two loops the worker host runs: Worker (sixty seconds) and DailyWorker (a day).</summary>
    private static string DaemonSource()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        for (var i = 0; i < 8 && directory is not null; i++, directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "src", "Azbakeya.Worker", "Worker.cs");
            if (File.Exists(candidate)) return File.ReadAllText(candidate);
        }

        throw new InvalidOperationException("Worker.cs was not found above the test output directory.");
    }

    private sealed class UnconfiguredStorage : IObjectStorage
    {
        public bool IsConfigured => false;
        public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime) =>
            throw new InvalidOperationException("Object storage is not configured.");
        public Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct) => Task.FromResult<StoredObject?>(null);
        public Task DeleteAsync(string objectKey, CancellationToken ct) => Task.CompletedTask;
        public Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<StoredObjectInfo>>(Array.Empty<StoredObjectInfo>());
        public string PublicUrl(string objectKey) => objectKey;
        public Task<string> ServedKeyAsync(string objectKey, CancellationToken ct) => Task.FromResult(objectKey);
        public string? ObjectKeyFromUrl(string url) => null;
    }

    /// <summary>
    /// A bucket in memory that deletes the way the real one does: the key, and every object under the
    /// same stem. That second half is the point of the test above.
    /// </summary>
    private sealed class MemoryStorage : IObjectStorage
    {
        private readonly Dictionary<string, DateTimeOffset> _objects = new(StringComparer.Ordinal);

        public MemoryStorage(params string[] keys)
        {
            foreach (var key in keys) _objects[key] = DateTimeOffset.UtcNow.AddDays(-3);
        }

        public bool Holds(string key) => _objects.ContainsKey(key);

        public bool IsConfigured => true;

        public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime) =>
            new($"/api/uploads/{objectKey}", objectKey, DateTimeOffset.UtcNow.AddMinutes(15));

        public Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct) =>
            Task.FromResult(_objects.ContainsKey(objectKey) ? new StoredObject(1, "image/webp") : null);

        public Task DeleteAsync(string objectKey, CancellationToken ct)
        {
            var stem = OrphanSweep.StemOf(objectKey);
            foreach (var key in _objects.Keys.Where(k => OrphanSweep.StemOf(k) == stem).ToList())
                _objects.Remove(key);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<StoredObjectInfo>>(_objects
                .Where(pair => pair.Key.StartsWith(prefix, StringComparison.Ordinal))
                .Select(pair => new StoredObjectInfo(pair.Key, 1, pair.Value))
                .ToList());

        public string PublicUrl(string objectKey) => $"/api/uploads/{objectKey}";

        public Task<string> ServedKeyAsync(string objectKey, CancellationToken ct) => Task.FromResult(objectKey);

        public string? ObjectKeyFromUrl(string url) =>
            url.StartsWith("/api/uploads/", StringComparison.Ordinal) ? url["/api/uploads/".Length..] : null;
    }
}
