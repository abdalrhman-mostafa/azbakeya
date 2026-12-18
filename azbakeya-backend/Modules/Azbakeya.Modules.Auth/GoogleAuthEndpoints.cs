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
/// (SecurityMiddleware) because they carry no session of their own: the `state` row is the
/// protection. The callback sets the same HttpOnly session cookie a password login sets.
/// </summary>
public static class GoogleAuthEndpoints
{
    public static IEndpointRouteBuilder MapGoogleAuthEndpoints(this IEndpointRouteBuilder app, AuthOptions authOptions)
    {
        var group = app.MapGroup("/api/auth/google").WithTags("Authentication");

        group.MapGet("/start", async (string? returnTo, GoogleAuthService service, CancellationToken ct) =>
        {
            var url = await service.StartAsync(returnTo, ct);
            if (url is null)
                return Results.Problem(
                    "Google sign-in is not configured on this server. Sign in with your email and password.",
                    statusCode: StatusCodes.Status503ServiceUnavailable);

            return Results.Redirect(url);
        }).WithName("GoogleStart");

        group.MapGet("/callback", async (string? code, string? state, string? error, HttpContext http,
            GoogleAuthService service, IOptions<GoogleOptions> google, CancellationToken ct) =>
        {
            var result = await service.CompleteAsync(
                state, code, error,
                http.Request.Headers.UserAgent.ToString(),
                http.Connection.RemoteIpAddress?.ToString(),
                ct);

            var origin = google.Value.FrontendOrigin.TrimEnd('/');

            switch (result.Status)
            {
                case GoogleSignInStatus.SignedIn when result.SessionToken is not null:
                    AuthEndpoints.SetSessionCookie(http, result.SessionToken, authOptions);
                    return Results.Redirect(origin + GoogleAuthService.SafeReturnTo(result.ReturnTo));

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
}
