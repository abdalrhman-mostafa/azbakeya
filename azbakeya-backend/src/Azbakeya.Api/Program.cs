using System.Threading.RateLimiting;
using Azbakeya.Api.Auth;
using Azbakeya.Api.Middleware;
using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Email;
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
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var isDevelopment = builder.Environment.IsDevelopment();

var connectionString = config.GetConnectionString("Postgres")
    ?? throw new InvalidOperationException("ConnectionStrings:Postgres is required.");

builder.Services.AddSingleton<IDbConnectionFactory, NpgsqlConnectionFactory>();
builder.Services.AddSingleton<IPasswordHasher, Argon2PasswordHasher>();
builder.Services.AddSingleton<ISessionTokenService, SessionTokenService>();
builder.Services.AddSingleton<IClock, Azbakeya.Infrastructure.Time.SystemClock>();

builder.Services.Configure<EmailOptions>(config.GetSection("Email"));
builder.Services.Configure<GoogleOptions>(config.GetSection("Google"));

// One switch decides where email goes. With no configuration at all it stays on the console
// sender, which writes the whole message to the log: the verification and reset flows work on a
// fresh checkout with no account anywhere, and nothing leaves the machine.
var emailProvider = (config["Email:Provider"] ?? "console").Trim();
if (emailProvider.Equals("smtp", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
}
else
{
    builder.Services.AddSingleton<IEmailSender, ConsoleEmailSender>();
}

builder.Services.AddScoped<IEmailTokenRepository, EmailTokenRepository>();
builder.Services.AddScoped<IOAuthLoginStateStore, OAuthLoginStateStore>();
builder.Services.AddHttpClient<IGoogleOAuthClient, GoogleOAuthClient>();
builder.Services.AddScoped<EmailAuthService>();
builder.Services.AddScoped<GoogleAuthService>();

builder.Services.AddScoped<IUserRepository, UserRepository>();
builder.Services.AddScoped<ISessionRepository, SessionRepository>();
builder.Services.AddScoped<ILocationRepository, LocationRepository>();
builder.Services.AddScoped<AuthService>();

builder.Services.AddScoped<ICatalogRepository, CatalogRepository>();
builder.Services.AddScoped<IListingRepository, ListingRepository>();
builder.Services.AddScoped<BulkImportService>();
builder.Services.AddScoped<IFavoriteRepository, FavoriteRepository>();
builder.Services.AddScoped<IChatRepository, ChatRepository>();
builder.Services.AddSingleton<IObjectStorage, R2ObjectStorage>();
builder.Services.AddSingleton<IOutboxWriter, OutboxWriter>();
builder.Services.AddSingleton<INotificationWriter, NotificationWriter>();
builder.Services.AddScoped<IExchangeRepository, ExchangeRepository>();
builder.Services.AddScoped<IBookstoreRepository, BookstoreRepository>();
builder.Services.AddScoped<IModerationRepository, ModerationRepository>();
builder.Services.AddScoped<INotificationRepository, NotificationRepository>();
builder.Services.AddScoped<IMonetizationRepository, MonetizationRepository>();

builder.Services
    .AddAuthentication(SessionAuthenticationHandler.SchemeName)
    .AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>(
        SessionAuthenticationHandler.SchemeName, _ => { });
builder.Services.AddAuthorization(options =>
    options.AddPolicy("Admin", policy => policy.RequireClaim("account_type", "ADMIN")));

var allowedOrigins = config.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? Array.Empty<string>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        if (allowedOrigins.Length == 0) return;
        policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials();
    });
});

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = config.GetValue("RateLimiting:AuthPermitLimit", 10),
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0
        }));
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
}

app.UseExceptionHandler();
app.UseSecurityHeaders(isDevelopment);
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseCsrfProtection();
app.UseAuthorization();

app.MapOpenApi();
app.MapGet("/health", () => Results.Ok(new { status = "ok" })).WithTags("Health");
app.MapGet("/health/ready", async (IDbConnectionFactory factory, CancellationToken ct) =>
{
    using var db = await factory.OpenAsync(ct);
    var ok = await db.ExecuteScalarAsync<bool>("select 1 = 1");
    return ok ? Results.Ok(new { status = "ready" }) : Results.StatusCode(503);
}).WithTags("Health");

var authOptions = new AuthOptions { SecureCookies = !isDevelopment, AllowedOrigins = allowedOrigins };

app.MapAuthEndpoints(authOptions);
app.MapEmailAuthEndpoints();
app.MapGoogleAuthEndpoints(authOptions);
app.MapUsersEndpoints();
app.MapCatalogEndpoints();
app.MapBulkImportEndpoints();
app.MapEngagementEndpoints();
app.MapExchangeEndpoints();
app.MapBookstoreEndpoints();
app.MapModerationEndpoints();
app.MapNotificationEndpoints();
app.MapAdsEndpoints();

app.Logger.LogInformation("Email provider: {Provider}. Google sign-in configured: {Google}.",
    emailProvider,
    app.Services.GetRequiredService<IOptions<GoogleOptions>>().Value.IsConfigured);

app.Run();
return 0;

public partial class Program;
