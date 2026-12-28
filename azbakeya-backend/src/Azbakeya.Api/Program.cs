using System.Net;
using System.Threading.RateLimiting;
using Azbakeya.Api.Auth;
using Azbakeya.Api.Development;
using Azbakeya.Api.Endpoints;
using Azbakeya.Api.Health;
using Azbakeya.Api.Middleware;
using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Email;
using Azbakeya.Infrastructure.Push;
using Azbakeya.Infrastructure.Security;
using Azbakeya.Infrastructure.Storage;
using Azbakeya.Modules.Ads;
using Azbakeya.Modules.Catalog;
using Azbakeya.Modules.Exchange;
using Azbakeya.Modules.Moderation;
using Azbakeya.Modules.Notifications;
using Azbakeya.Infrastructure.Time;
using Azbakeya.Modules.Auth;
using Azbakeya.Modules.Users;
using Dapper;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var isDevelopment = builder.Environment.IsDevelopment();

var connectionString = config.GetConnectionString("Postgres")
    ?? throw new InvalidOperationException("ConnectionStrings:Postgres is required.");

// Errors reach Sentry when a DSN is configured, and nothing is sent when it is not. The settings
// live in appsettings under `Sentry`, which the SDK reads itself: the project's own ingestion
// address, no default PII, no request bodies, and a trace rate of one in ten in production and all
// of them in Development. `SENTRY_DSN` in the environment overrides the address.
builder.WebHost.UseSentry();

builder.Services.AddSingleton<IDbConnectionFactory, NpgsqlConnectionFactory>();
builder.Services.AddSingleton<IPasswordHasher, Argon2PasswordHasher>();
builder.Services.AddSingleton<ISessionTokenService, SessionTokenService>();
builder.Services.AddSingleton<IClock, Azbakeya.Infrastructure.Time.SystemClock>();

builder.Services.Configure<EmailOptions>(config.GetSection("Email"));
builder.Services.Configure<PushOptions>(config.GetSection("Push"));
builder.Services.Configure<GoogleOptions>(config.GetSection("Google"));

// One switch decides where email goes. With no configuration at all it stays on the console
// sender: the verification and reset flows work on a fresh checkout with no account anywhere, and
// nothing leaves the machine. In Development that sender writes the whole message, link included;
// anywhere else it writes the envelope only, because a log is not a private place for a
// single-use reset link.
var emailProvider = (config["Email:Provider"] ?? "console").Trim();
if (emailProvider.Equals("smtp", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
}
else
{
    builder.Services.AddSingleton<IEmailSender>(services => new ConsoleEmailSender(
        services.GetRequiredService<ILogger<ConsoleEmailSender>>(),
        includeBody: isDevelopment));
}

builder.Services.AddSingleton<IEmailThrottle, InMemoryEmailThrottle>();

builder.Services.AddScoped<IEmailTokenRepository, EmailTokenRepository>();
builder.Services.AddScoped<IOAuthLoginStateStore, OAuthLoginStateStore>();
if (isDevelopment && config.GetValue("Google:UseFakeClient", false))
{
    // A local stack cannot complete a real Google round trip, so the two network calls are replaced
    // and nothing else is. Development plus an explicit setting, and compose.prod.yml is Production.
    builder.Services.AddSingleton<IGoogleOAuthClient, DevelopmentGoogleClient>();
}
else
{
    builder.Services.AddHttpClient<IGoogleOAuthClient, GoogleOAuthClient>(client =>
        client.Timeout = TimeSpan.FromSeconds(15));
}

// Every 5xx, counted so /health/report can answer for it. See ErrorSignal.
builder.Services.AddSingleton<ErrorSignal>();
builder.Services.AddScoped<EmailAuthService>();
builder.Services.AddScoped<GoogleAuthService>();

builder.Services.AddScoped<IUserRepository, UserRepository>();
builder.Services.AddScoped<IEmailNoticeGate, EmailNoticeRepository>();
builder.Services.AddScoped<INotices, EmailNotices>();
builder.Services.AddScoped<ISessionRepository, SessionRepository>();
builder.Services.AddScoped<ILocationRepository, LocationRepository>();
builder.Services.AddScoped<AuthService>();

builder.Services.AddScoped<ICatalogRepository, CatalogRepository>();
builder.Services.AddScoped<IListingRepository, ListingRepository>();
builder.Services.AddScoped<BulkImportService>();

// Reading a shelf of books out of a photograph. One vision provider, off unless Vision:ApiKey is
// set: with no key the endpoint answers 503 and everything else in the app is unaffected.
builder.Services.Configure<BookVisionOptions>(config.GetSection("Vision"));
builder.Services.AddHttpClient<IBookVisionProvider, OpenAiBookVisionProvider>();
builder.Services.AddScoped<ShelfScanService>();
builder.Services.AddScoped<IFavoriteRepository, FavoriteRepository>();
builder.Services.AddScoped<IChatRepository, ChatRepository>();
// Photo storage. S3 when it is configured; otherwise, in Development, the API's own disk, so a
// checkout with no Cloudflare account can still list a book with photos. Outside Development an
// unconfigured server keeps the documented 503 rather than writing images to a container's disk.
builder.Services.AddSingleton<IObjectStorage>(services =>
{
    var r2 = new S3ObjectStorage(config);

    // Photos are read through this API, never from the bucket, so the bucket's permissions cannot
    // break a card in the catalogue. A deployment that still sets Storage__PublicBaseUrl is ignored,
    // and one line at boot is cheaper than a broken image per listing. Remove the variable when the
    // next deploy touches that environment file.
    //
    // Reading through the API is not the same as the bucket being private. On 2026-12-25 this bucket
    // answered anonymous GetObject for every object it held, listing photos and database dumps
    // alike, and this comment used to claim otherwise. What keeps photos off the open internet is
    // the bucket's own policy and Block Public Access settings, and nothing in this application.
    var ignoredBase = config["Storage:PublicBaseUrl"];
    if (!string.IsNullOrWhiteSpace(ignoredBase))
        services.GetRequiredService<ILoggerFactory>().CreateLogger("Storage").LogWarning(
            "Storage__PublicBaseUrl is set to {Base} and is ignored: photos are served from {Path}. " +
            "Remove it from the environment.",
            ignoredBase, S3ObjectStorage.UploadPath);

    if (r2.IsConfigured || !isDevelopment) return r2;

    var local = new LocalObjectStorage(config);
    services.GetRequiredService<ILoggerFactory>().CreateLogger("Storage").LogWarning(
        "Storage is not configured, so Development keeps uploaded photos on local disk at {Root} and " +
        "serves them from {Path}. Set Storage__Endpoint, Storage__Bucket, Storage__AccessKey and " +
        "Storage__SecretKey to use S3 instead.", local.Root, LocalObjectStorage.UploadPath);
    return local;
});
builder.Services.AddSingleton<IOutboxWriter, OutboxWriter>();
// Login failures are counted per account, so guessing at one account cannot lock out its neighbours.
builder.Services.AddSingleton<ILoginThrottle, Azbakeya.Infrastructure.Auth.InMemoryLoginThrottle>();
builder.Services.AddSingleton<Azbakeya.Infrastructure.Database.BookstorePlanSync>();
builder.Services.AddSingleton<INotificationWriter, NotificationWriter>();
// The one notice a shop sends without touching anyone: "something new is on the shelf", to the
// readers who follow it. Scoped with the repositories it reads.
builder.Services.AddScoped<IFollowerNotices, Azbakeya.Infrastructure.Notify.FollowerNotices>();
// The welcome a new account gets in its bell, once, pointing at the guide.
builder.Services.AddScoped<IWelcomeNotice, Azbakeya.Infrastructure.Notify.WelcomeNotice>();
// The ISBN lookup the sheet import uses, on the server and cached: Google Books then Open Library,
// the same two sources the site's own /isbn route asks.
builder.Services.AddMemoryCache();
builder.Services.AddHttpClient<Azbakeya.Modules.Catalog.IsbnCoverLookup>();
// Web Push. The sender holds one HttpClient, so it is a singleton; the notifier reads the reader's
// switch and their subscriptions per notice, so it is scoped with the repositories it uses.
builder.Services.AddSingleton<IPushSender, WebPushSender>();
builder.Services.AddScoped<IPushNotifier, PushNotifier>();
builder.Services.AddScoped<IExchangeRepository, ExchangeRepository>();
// The buyer's hold: the reservation row, the cap, the expiry, and the notices that follow each.
builder.Services.AddScoped<IReservationRepository, ReservationRepository>();
builder.Services.AddScoped<IBookstoreRepository, BookstoreRepository>();
builder.Services.AddScoped<IModerationRepository, ModerationRepository>();
builder.Services.AddScoped<INotificationRepository, NotificationRepository>();
builder.Services.AddScoped<IMonetizationRepository, MonetizationRepository>();

builder.Services
    .AddAuthentication(SessionAuthenticationHandler.SchemeName)
    .AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>(
        SessionAuthenticationHandler.SchemeName, _ => { });
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy(Policies.Admin, policy => policy.RequireClaim("account_type", "ADMIN"));

    // Browsing and reading stay open to anyone. What needs a confirmed address is the handful of
    // actions that put something into the marketplace or into another person's inbox: posting a
    // listing, messaging a seller, proposing an exchange. The claim is written by
    // SessionAuthenticationHandler from the account row it re-reads on every request, so confirming
    // an address takes effect on the next call with no new session.
    options.AddPolicy(Policies.VerifiedEmail, policy => policy
        .RequireAuthenticatedUser()
        .RequireClaim("email_verified", "true"));
});

// Only used to give that one policy failure a body the site can show; see the class.
builder.Services.AddSingleton<IAuthorizationMiddlewareResultHandler, EmailVerificationResultHandler>();

var allowedOrigins = config.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? Array.Empty<string>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        if (allowedOrigins.Length == 0) return;
        policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials();
    });
});

// Proxy headers. In every documented setup the browser reaches the API through something else: the
// Next server, a load balancer, Cloudflare. The socket address is then the proxy's, and the real
// client address exists only in X-Forwarded-For. Trusting that header unconditionally would let any
// client choose its own address and walk past the rate limiter, so only the proxies and networks
// named in configuration may set it. With nothing configured the framework default stands (loopback
// only), which is the local setup and trusts nothing a remote client can forge.
var knownProxyAddresses = config.GetSection("Proxy:KnownProxies").Get<string[]>() ?? Array.Empty<string>();
var knownProxyNetworks = config.GetSection("Proxy:KnownNetworks").Get<string[]>() ?? Array.Empty<string>();
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;

    // One hop: the right-most entry is the one the trusted proxy wrote. Everything to its left was
    // supplied by the client and is ignored.
    options.ForwardLimit = config.GetValue("Proxy:ForwardLimit", 1);

    foreach (var value in knownProxyAddresses)
    {
        if (!IPAddress.TryParse(value.Trim(), out var address))
            throw new InvalidOperationException(
                $"Proxy:KnownProxies contains '{value}', which is not an IP address. " +
                "Use one address per entry, for example Proxy__KnownProxies__0=127.0.0.1.");
        options.KnownProxies.Add(address);
    }

    foreach (var value in knownProxyNetworks)
    {
        if (!ProxyNetworks.TryParse(value, out var network))
            throw new InvalidOperationException(
                $"Proxy:KnownNetworks contains '{value}', which is not a network in CIDR form. " +
                "Use a prefix, for example Proxy__KnownNetworks__0=172.16.0.0/12.");
        options.KnownIPNetworks.Add(network);
    }
});

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    // One bucket per route and per client address. The address on its own was not enough: every
    // request that came through the Next server had the proxy's address, so the whole site shared
    // one budget and the eleventh login attempt in a minute, from anyone, locked out everyone.
    options.AddPolicy("auth", context => Window(context, "auth",
        config.GetValue("RateLimiting:AuthPermitLimit", 10)));

    // The public reads a harvester walks: the seller card and the listing list. Deliberately
    // generous, because server-rendered pages call the API from the proxy's address, so this
    // budget is shared by every visitor the proxy serves.
    options.AddPolicy("public", context => Window(context, "public",
        config.GetValue("RateLimiting:PublicPermitLimit", 300)));

    // The traffic beacon: one request per page view, sent by the Next server rather than a browser,
    // so the whole site shares one address again. Generous, and its own bucket so it can never eat
    // the budget a page's own reads need.
    options.AddPolicy("traffic", context => Window(context, "traffic",
        config.GetValue("RateLimiting:TrafficPermitLimit", 1200)));

    // Issuing a presigned URL is cheap, but each one can become a stored object, so a signed-in
    // seller gets a bounded number per window. Per person rather than per address: it is their
    // budget, and it follows them from phone to laptop. This is the second half of the upload
    // ceiling - the signature bounds each object, this bounds how many can be minted.
    options.AddPolicy("upload", context => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: RateLimitKeys.ForUser("upload", context),
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = config.GetValue("RateLimiting:UploadPermitLimit", 60),
            Window = TimeSpan.FromMinutes(config.GetValue("RateLimiting:UploadWindowMinutes", 10)),
            QueueLimit = 0
        }));

    // Photo reading costs a paid vision call per image, so the budget is small and per person
    // rather than per address: one seller on a phone and the same seller on a laptop share it,
    // and a script with a session cannot spend the account's credit in a loop.
    options.AddPolicy("shelf-scan", context => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: RateLimitKeys.ForUser("shelf-scan", context),
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = config.GetValue("RateLimiting:ShelfScanPermitLimit", 6),
            Window = TimeSpan.FromMinutes(config.GetValue("RateLimiting:ShelfScanWindowMinutes", 10)),
            QueueLimit = 0
        }));

    // The contact endpoint is the one place a session can walk: every seller id answers with a
    // number, so one account could collect the whole catalogue. A buyer opens a handful of sellers
    // in an evening, so the budget is per person and small, and every refusal is logged with the
    // account and the route so a harvest is visible afterwards.
    options.AddPolicy("seller-contact", context => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: RateLimitKeys.ForUser("seller-contact", context),
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = config.GetValue("RateLimiting:SellerContactPermitLimit", 20),
            Window = TimeSpan.FromMinutes(config.GetValue("RateLimiting:SellerContactWindowMinutes", 60)),
            QueueLimit = 0
        }));

    // The ISBN lookup spends somebody else's quota: Google Books counts every call against one
    // anonymous budget per address, and Open Library asks to be treated gently. One call covers up
    // to sixty ISBNs, so this is a whole sheet every few minutes and still nowhere near enough to
    // walk a catalogue: twenty calls is twelve hundred books, and a seller imports a shelf.
    options.AddPolicy("isbn-lookup", context => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: RateLimitKeys.ForUser("isbn-lookup", context),
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = config.GetValue("RateLimiting:IsbnLookupPermitLimit", 20),
            Window = TimeSpan.FromMinutes(config.GetValue("RateLimiting:IsbnLookupWindowMinutes", 10)),
            QueueLimit = 0
        }));

    // Everything a signed-in person can do in a loop: open a thread, send a message, save a book,
    // report one. Per person and generous for an evening's use, so a script cannot flood a seller's
    // inbox or a moderator's queue while a real buyer never notices it.
    options.AddPolicy("member-write", context => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: RateLimitKeys.ForUser("member-write", context),
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = config.GetValue("RateLimiting:MemberWritePermitLimit", 40),
            Window = TimeSpan.FromMinutes(config.GetValue("RateLimiting:MemberWriteWindowMinutes", 10)),
            QueueLimit = 0
        }));

    // One line per refusal, whoever was refused and whatever they asked for. A refusal is the
    // interesting event: it is what a harvest looks like from here.
    options.OnRejected = (context, _) =>
    {
        var http = context.HttpContext;
        var account = http.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
                      ?? "anonymous";
        var route = (http.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? http.Request.Path.Value;
        var seller = http.Request.RouteValues.TryGetValue("id", out var id) ? id?.ToString() : null;
        http.RequestServices.GetRequiredService<ILoggerFactory>()
            .CreateLogger("Azbakeya.RateLimit")
            .LogWarning("Rate limit refused account {Account} on {Route} for seller {Seller} from {Address}.",
                account, route, seller ?? "-", http.Connection.RemoteIpAddress?.ToString() ?? "-");
        http.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
            http.Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString();

        return ValueTask.CompletedTask;
    };

    static RateLimitPartition<string> Window(HttpContext context, string policy, int permitLimit) =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: RateLimitKeys.For(policy, context),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = permitLimit,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            });
});

builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();

var app = builder.Build();

var autoMigrate = config.GetValue("Database:AutoMigrate", false);
if (args.Contains("--migrate") || autoMigrate)
{
    var scriptsPath = DatabaseMigrator.ResolveScriptsPath(config["Database:MigrationsPath"]);

    var migrator = new DatabaseMigrator(connectionString, scriptsPath, app.Services.GetRequiredService<ILogger<DatabaseMigrator>>());
    var result = migrator.Run();

    app.Logger.LogInformation("Migrations successful={Successful} executed={Count} error={Error}",
        result.Successful, result.ScriptsExecuted, result.Error);

    if (args.Contains("--migrate")) return result.Successful ? 0 : 1;
    if (!result.Successful) throw new InvalidOperationException("Database migrations failed: " + result.Error);

    // The bookstore plans are configuration, so the price he sets lives in configuration and is
    // written into ads.plans here, where a subscription can point at it.
    await app.Services.GetRequiredService<Azbakeya.Infrastructure.Database.BookstorePlanSync>().RunAsync();
}

// A development database full of believable data, written through the application's own services.
// Development only: it creates accounts with a known password, so outside Development it refuses
// unless --seed-force says otherwise. It is idempotent, so running it twice changes nothing.
if (args.Contains("--seed"))
{
    return await DevelopmentSeeder.RunAsync(app, args.Contains("--seed-force"));
}

app.UseForwardedHeaders();

// Outermost, so it sees the status the client actually received: a handler returning 500 and an
// exception the handler below catches both end up counted the same way.
app.UseMiddleware<ErrorSignalMiddleware>();

app.UseExceptionHandler();
app.UseSecurityHeaders(isDevelopment);
app.UseCors();
app.UseAuthentication();
app.UseCsrfProtection(isDevelopment);
app.UseAuthorization();

// After authentication, so a per-person budget can see whose budget it is.
app.UseRateLimiter();

if (isDevelopment)
{
    app.MapOpenApi();
}
// Which commit is serving. The deploy passes the commit it checked out into the container as
// Build__Commit, so a plain curl answers the question the deploy log used to be the only witness
// for. A local run has no deploy behind it and says so rather than inventing a commit.
var buildCommit = app.Configuration["Build:Commit"] is { Length: > 0 } sha ? sha : "unknown";
// HEAD as well as GET: a monitor that HEADs the health endpoint saw 405 on a healthy site.
app.MapMethods("/health", new[] { "GET", "HEAD" }, () => Results.Ok(new { status = "ok", commit = buildCommit })).WithTags("Health");
app.MapGet("/health/ready", async (IDbConnectionFactory factory, CancellationToken ct) =>
{
    try
    {
        using var db = await factory.OpenAsync(ct);
        var ok = await db.ExecuteScalarAsync<bool>("select 1 = 1");
        return ok ? Results.Ok(new { status = "ready" }) : Results.StatusCode(503);
    }
    catch
    {
        return Results.Json(new { status = "not_ready" }, statusCode: 503);
    }
}).WithTags("Health");

// What a watchdog reads: is the database reachable, and has the site failed anybody recently. 503
// when either answer is bad, so `curl -f` is the whole check. Counts and a timestamp only: never a
// path, never a user, because this route is public by design.
app.MapGet("/health/report", async (IDbConnectionFactory factory, ErrorSignal signal, CancellationToken ct) =>
{
    var database = "ok";
    try
    {
        using var db = await factory.OpenAsync(ct);
        if (!await db.ExecuteScalarAsync<bool>("select 1 = 1")) database = "error";
    }
    catch
    {
        database = "error";
    }

    // What the worker last saw when it fetched every picture a row names. A cover the site cannot
    // draw is a broken page, so it is part of the answer rather than a note beside it.
    var photos = new PhotoCheck(0, 0, null);
    try
    {
        using var db = await factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<(DateTimeOffset CheckedAt, int Checked, int Failing)>(
            "select checked_at, checked, failing from core.content_checks where name = 'listing-photos'");
        if (row != default) photos = new PhotoCheck(row.Checked, row.Failing, row.CheckedAt);
    }
    catch
    {
        // A health route that throws is a health route nobody can read. No row, no verdict on pictures.
    }

    var now = DateTimeOffset.UtcNow;
    var (last15, lastHour, lastAt) = signal.Snapshot(now);
    var healthy = database == "ok" && last15 == 0 && photos.Failing == 0;

    var report = new HealthReport(
        healthy ? "ok" : "degraded",
        buildCommit,
        database,
        last15,
        lastHour,
        lastAt,
        (long)(now - System.Diagnostics.Process.GetCurrentProcess().StartTime.ToUniversalTime()).TotalSeconds,
        photos);

    return Results.Json(report, statusCode: healthy ? 200 : 503);
}).WithTags("Health");

var authOptions = new AuthOptions { SecureCookies = !isDevelopment, AllowedOrigins = allowedOrigins };

app.MapAuthEndpoints(authOptions);
app.MapEmailAuthEndpoints();
app.MapGoogleAuthEndpoints(authOptions);
app.MapUsersEndpoints();
app.MapOnboardingEndpoints();
app.MapContactEndpoints();
app.MapCatalogEndpoints();
app.MapBulkImportEndpoints();

// The local stand-in for S3 exists only where it is registered, and only in Development.
if (app.Services.GetRequiredService<IObjectStorage>() is LocalObjectStorage)
    app.MapDevUploadEndpoints();

// With a bucket configured, the browser uploads and reads photos through this API instead of the
// bucket: the site's CSP is connect-src 'self', so a presigned cross-origin PUT never leaves the page.
if (app.Services.GetRequiredService<IObjectStorage>() is S3ObjectStorage)
    app.MapUploadEndpoints();
app.MapTrafficEndpoints();
app.MapShelfScanEndpoints();
app.MapEngagementEndpoints();
app.MapExchangeEndpoints();
app.MapReservationEndpoints();
app.MapBookstoreEndpoints();
app.MapModerationEndpoints();
app.MapNotificationEndpoints();
app.MapAdsEndpoints();

app.Logger.LogInformation("Email provider: {Provider}. Google sign-in configured: {Google}.",
    emailProvider,
    app.Services.GetRequiredService<IOptions<GoogleOptions>>().Value.IsConfigured);

app.Logger.LogInformation("Shelf photo reading configured: {Vision}.",
    app.Services.GetRequiredService<IOptions<BookVisionOptions>>().Value.IsConfigured);

if (!emailProvider.Equals("smtp", StringComparison.OrdinalIgnoreCase) && !isDevelopment)
{
    app.Logger.LogWarning(
        "Email:Provider is '{Provider}'. No email will be delivered, and message bodies are not written to the " +
        "log outside Development, so verification and password-reset links will never reach anyone. " +
        "Before launch set Email__Provider=smtp with Email__Smtp__Host, Email__Smtp__Port, " +
        "Email__Smtp__Username, Email__Smtp__Password and Email__FromAddress.",
        emailProvider);
}

app.Run();
return 0;

public partial class Program;
