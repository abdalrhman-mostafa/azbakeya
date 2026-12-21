using System.Security.Cryptography;
using System.Text;
using Azbakeya.Infrastructure.Security;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Options;

namespace Azbakeya.Modules.Auth;

/// <summary>
/// Two GET routes: the one that leaves for Google, and the one Google comes back to.
///
/// They are GETs because they are browser navigations, and they are exempt from the CSRF check
/// (SecurityMiddleware) because they carry no session of their own. Two things protect the round
/// trip instead:
///
///   * the `state` row in the database, which proves the round trip started on this server and can
///     only be spent once;
///   * a short-lived HttpOnly cookie holding the same state, set on /start and required on the
///     callback, which proves it started in this browser. Without the second check a callback link
///     minted by anyone works in a victim's browser: that is login CSRF, and it signs the victim into
///     the attacker's account, where their next listing lands.
///
/// The callback sets the same HttpOnly session cookie a password login sets.
/// </summary>
public static class GoogleAuthEndpoints
{
    public const string StateCookie = "azb_oauth_state";

    /// <summary>Sent only to the two Google routes, and only back to the browser that started.</summary>
    private const string StateCookiePath = "/api/auth/google";

    public static IEndpointRouteBuilder MapGoogleAuthEndpoints(this IEndpointRouteBuilder app, AuthOptions authOptions)
    {
        var group = app.MapGroup("/api/auth/google").WithTags("Authentication");

        group.MapGet("/start", async (string? returnTo, GoogleAuthService service, HttpContext http,
            CancellationToken ct) =>
        {
            var start = await service.StartAsync(returnTo, ct);
            if (start is null)
                return Results.Problem(
                    "Google sign-in is not configured on this server. Sign in with your email and password.",
                    statusCode: StatusCodes.Status503ServiceUnavailable);

            http.Response.Cookies.Append(StateCookie, start.State, new CookieOptions
            {
                HttpOnly = true,
                Secure = authOptions.SecureCookies,
                SameSite = SameSiteMode.Lax,
                Path = StateCookiePath,
                MaxAge = GoogleAuthService.StateLifetime,
                IsEssential = true
            });

            return Results.Redirect(start.Url);
        }).WithName("GoogleStart");

        group.MapGet("/callback", async (string? code, string? state, string? error, HttpContext http,
            GoogleAuthService service, IOptions<GoogleOptions> google, CancellationToken ct) =>
        {
            var origin = google.Value.FrontendOrigin.TrimEnd('/');

            // One use only, whether it matched or not.
            var cookie = http.Request.Cookies[StateCookie];
            http.Response.Cookies.Delete(StateCookie, new CookieOptions
            {
                Path = StateCookiePath,
                Secure = authOptions.SecureCookies
            });

            if (!StateMatches(cookie, state))
                return Results.Redirect($"{origin}/login?google=failed");

            var result = await service.CompleteAsync(
                state, code, error,
                http.Request.Headers.UserAgent.ToString(),
                http.Connection.RemoteIpAddress?.ToString(),
                ct);

            switch (result.Status)
            {
                case GoogleSignInStatus.SignedIn when result.SessionToken is not null:
                    AuthEndpoints.SetSessionCookie(http, result.SessionToken, authOptions);
                    var landOn = GoogleAuthService.SafeReturnTo(result.ReturnTo);

                    // Google never asks for a phone, a governorate or a district, and an account
                    // without them cannot be reached from its own listing. A new Google account, and
                    // an older one that is still missing them, is sent to the step that asks, with
                    // the page it wanted kept so it lands there once the step is done or skipped.
                    if (result.NeedsOnboarding)
                        return Results.Redirect(
                            $"{origin}/register/complete?returnTo={Uri.EscapeDataString(landOn)}");

                    return Results.Redirect(origin + landOn);

                case GoogleSignInStatus.EmailUnverified:
                    return Results.Redirect($"{origin}/login?google=email-unverified");

                case GoogleSignInStatus.NotConfigured:
                    return Results.Redirect($"{origin}/login?google=not-configured");

                default:
                    return Results.Redirect($"{origin}/login?google=failed");
            }
        }).WithName("GoogleCallback");

        return app;
    }

    /// <summary>
    /// The cookie and the query value must be the same string. Constant time, because both are
    /// secrets for as long as the round trip is open.
    /// </summary>
    private static bool StateMatches(string? cookie, string? state) =>
        !string.IsNullOrEmpty(cookie)
        && !string.IsNullOrEmpty(state)
        && CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(cookie), Encoding.UTF8.GetBytes(state));
}
