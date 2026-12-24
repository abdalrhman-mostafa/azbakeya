using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Logging;
using Azbakeya.Modules.Auth.Contracts;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Auth;

public sealed class AuthOptions
{
    public bool SecureCookies { get; init; }
    public string[] AllowedOrigins { get; init; } = Array.Empty<string>();
}

public static class AuthEndpoints
{
    public const string SessionCookie = "azb_session";
    public const string CsrfCookie = "azb_csrf";
    public const string CsrfHeader = "X-CSRF-Token";

    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app, AuthOptions options)
    {
        var group = app.MapGroup("/api/auth").WithTags("Authentication");

        group.MapPost("/register", async (RegisterRequest request, HttpContext http, AuthService auth,
            EmailAuthService emailAuth, ILoggerFactory logs, CancellationToken ct) =>
        {
            var (outcome, errors) = await auth.RegisterAsync(request, http.Request.Headers.UserAgent.ToString(), http.Connection.RemoteIpAddress?.ToString(), ct);
            if (!outcome.Succeeded)
                return Results.ValidationProblem(ToProblem(errors), outcome.Error, statusCode: outcome.StatusCode);

            SetSessionCookie(http, outcome.SessionToken!, options);

            // The account exists either way. A mail server that is down must never turn a created
            // account into a 500, so the confirmation link is best effort and the user can ask for
            // another one from /profile.
            try
            {
                await emailAuth.SendVerificationAsync(
                    outcome.User!, http.Connection.RemoteIpAddress?.ToString(), ct);
            }
            catch (Exception cause)
            {
                logs.CreateLogger("Azbakeya.Modules.Auth.Register")
                    .LogWarning(cause, "The verification email could not be sent.");
            }

            return Results.Created("/api/auth/me", new { user = UserResponse.From(outcome.User!) });
        }).RequireRateLimiting("auth").WithName("Register");

        group.MapPost("/login", async (LoginRequest request, HttpContext http, AuthService auth,
            ILoginThrottle throttle, CancellationToken ct) =>
        {
            // The account being guessed at is the one that waits. The address limit still applies,
            // but it is no longer the only thing standing between one account and a word list.
            if (throttle.IsLocked(request.Email))
                return Results.Problem(
                    "Too many attempts on this account. Wait a few minutes and try again.",
                    statusCode: StatusCodes.Status429TooManyRequests);

            var outcome = await auth.LoginAsync(request, http.Request.Headers.UserAgent.ToString(), http.Connection.RemoteIpAddress?.ToString(), ct);
            if (!outcome.Succeeded)
            {
                // Only a wrong password counts. A validation error is not a guess.
                if (outcome.StatusCode == StatusCodes.Status401Unauthorized) throttle.RecordFailure(request.Email);
                return Results.Problem(outcome.Error, statusCode: outcome.StatusCode);
            }

            throttle.Clear(request.Email);
            SetSessionCookie(http, outcome.SessionToken!, options);
            return Results.Ok(new { user = UserResponse.From(outcome.User!) });
        }).RequireRateLimiting("auth").WithName("Login");

        group.MapPost("/logout", async (HttpContext http, AuthService auth, CancellationToken ct) =>
        {
            await auth.LogoutAsync(http.Request.Cookies[SessionCookie], ct);
            http.Response.Cookies.Delete(SessionCookie, new CookieOptions
            {
                Path = "/",
                HttpOnly = true,
                Secure = options.SecureCookies,
                SameSite = SameSiteMode.Lax
            });
            return Results.NoContent();
        }).WithName("Logout");

        group.MapGet("/me", (HttpContext http) =>
        {
            var response = CurrentUser(http);
            return response is null ? Results.Unauthorized() : Results.Ok(new { user = response });
        }).RequireAuthorization().WithName("CurrentUser");

        // The answer a visitor gets before they are signed in. /me refuses an anonymous caller with
        // 401, which every browser then logs as a failed request on every page, so the site asks this
        // one instead and reads a null user as "nobody is signed in".
        group.MapGet("/session", (HttpContext http) =>
        {
            var response = CurrentUser(http);
            return Results.Ok(new { user = response });
        }).WithName("CurrentSession");

        // The language the account reads in. The site calls this when a signed-in reader uses the
        // other language, so the account follows them rather than the page an email was triggered
        // from. It is the account's own setting: only the account can change it.
        group.MapPut("/me/language", async (LanguageRequest request, HttpContext http,
            IUserRepository users, CancellationToken ct) =>
        {
            if (http.User.Identity?.IsAuthenticated != true) return Results.Unauthorized();
            if (!Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id))
                return Results.Unauthorized();

            var language = AuthService.NormaliseLanguage(request.Language);
            var stored = await users.SetPreferredLanguageAsync(id, language, ct);
            return stored ? Results.Ok(new { preferredLanguage = language }) : Results.NotFound();
        }).RequireAuthorization().WithName("SetLanguage");

        group.MapGet("/csrf", (HttpContext http, ISessionTokenService tokens) =>
        {
            var token = tokens.CreateCsrfToken();
            http.Response.Cookies.Append(CsrfCookie, token, new CookieOptions
            {
                HttpOnly = false,
                Secure = options.SecureCookies,
                SameSite = SameSiteMode.Lax,
                Path = "/",
                MaxAge = TimeSpan.FromHours(8)
            });
            return Results.Ok(new { csrfToken = token });
        }).WithName("CsrfToken");

        return app;
    }

    /// <summary>
    /// The signed-in user behind the request's session cookie, or null for a visitor with no
    /// session. /me and /session both answer from this, so the two can never disagree.
    /// </summary>
    private static UserResponse? CurrentUser(HttpContext http)
    {
        var principal = http.User;
        if (principal.Identity?.IsAuthenticated != true) return null;

        return new UserResponse(
            Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!),
            principal.FindFirstValue(ClaimTypes.Name) ?? string.Empty,
            principal.FindFirstValue(ClaimTypes.Email),
            principal.FindFirstValue("phone"),
            principal.FindFirstValue("account_type") ?? "INDIVIDUAL",
            principal.FindFirstValue("account_status") ?? "ACTIVE",
            short.TryParse(principal.FindFirstValue("district_id"), out var district) ? district : null,
            principal.FindFirstValue("whatsapp"),
            principal.FindFirstValue("facebook"),
            bool.TryParse(principal.FindFirstValue("email_verified"), out var verified) && verified,
            DateTimeOffset.Parse(principal.FindFirstValue("created_at") ?? DateTimeOffset.UtcNow.ToString("O")),
            bool.TryParse(principal.FindFirstValue("needs_onboarding"), out var onboarding) && onboarding,
            bool.TryParse(principal.FindFirstValue("has_password"), out var hasPassword) && hasPassword,
            // A session made before accounts carried a language has no claim for it, and English is
            // what those accounts read.
            AuthService.NormaliseLanguage(principal.FindFirstValue("language")));
    }

    private static Dictionary<string, string[]> ToProblem(IReadOnlyDictionary<string, string>? errors)
    {
        var result = new Dictionary<string, string[]>();
        if (errors is null) return result;
        foreach (var pair in errors) result[pair.Key] = new[] { pair.Value };
        return result;
    }

    public static void SetSessionCookie(HttpContext http, string token, AuthOptions options)
    {
        http.Response.Cookies.Append(SessionCookie, token, new CookieOptions
        {
            HttpOnly = true,
            Secure = options.SecureCookies,
            SameSite = SameSiteMode.Lax,
            Path = "/",
            MaxAge = AuthService.SessionLifetime,
            IsEssential = true
        });
    }
}
