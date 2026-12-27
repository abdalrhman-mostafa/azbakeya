using Azbakeya.Infrastructure.Storage;
using Azbakeya.Modules.Auth;

namespace Azbakeya.Api.Middleware;

public static class SecurityMiddleware
{
    public static IApplicationBuilder UseSecurityHeaders(this IApplicationBuilder app, bool isDevelopment)
    {
        return app.Use(async (context, next) =>
        {
            var headers = context.Response.Headers;
            headers["X-Content-Type-Options"] = "nosniff";
            headers["X-Frame-Options"] = "DENY";
            headers["Referrer-Policy"] = "no-referrer";
            headers["Cross-Origin-Opener-Policy"] = "same-origin";
            headers["Cross-Origin-Resource-Policy"] = "same-site";
            headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
            headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
            if (!isDevelopment) headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
            await next();
        });
    }

    public static IApplicationBuilder UseCsrfProtection(this IApplicationBuilder app, bool isDevelopment = false)
    {
        var exempt = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "/api/auth/login",
            "/api/auth/register",
            "/api/auth/csrf",
            "/api/auth/google/start",
            "/api/auth/google/callback",
            // The traffic beacon carries no session and writes nothing a person owns: it is the Next
            // server telling the API that a page was read. There is no cookie to protect here, and
            // the double-submit token cannot be sent by a server-to-server call.
            "/api/traffic/hit"
        };

        return app.Use(async (context, next) =>
        {
            var method = context.Request.Method;
            var isUnsafe = HttpMethods.IsPost(method) || HttpMethods.IsPut(method)
                           || HttpMethods.IsPatch(method) || HttpMethods.IsDelete(method);
            var path = context.Request.Path.Value ?? string.Empty;

            if (!isUnsafe || !path.StartsWith("/api", StringComparison.OrdinalIgnoreCase) || exempt.Contains(path))
            {
                await next();
                return;
            }

            // The Development stand-in for a presigned S3 upload. It is authorised by the one-time
            // token in the URL, the same way the presigned URL it replaces is, and it exists only in
            // Development. The double-submit token cannot be sent by a plain presigned PUT.
            if (isDevelopment && path.StartsWith(LocalObjectStorage.UploadPath, StringComparison.OrdinalIgnoreCase))
            {
                await next();
                return;
            }

            // The same route in a deployment with a bucket behind it. It replaces a presigned S3 URL
            // the browser refused to send under this site's connect-src 'self', and it is authorised
            // the same way: by a one-time token, not by the session cookie, so CSRF has nothing to
            // check here and the token is the whole of the authority.
            if (path.StartsWith(Azbakeya.Infrastructure.Storage.S3ObjectStorage.UploadPath, StringComparison.OrdinalIgnoreCase))
            {
                await next();
                return;
            }

            var cookie = context.Request.Cookies[AuthEndpoints.CsrfCookie];
            var header = context.Request.Headers[AuthEndpoints.CsrfHeader].ToString();

            var matches = !string.IsNullOrEmpty(cookie) && !string.IsNullOrEmpty(header)
                && System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
                    System.Text.Encoding.UTF8.GetBytes(cookie), System.Text.Encoding.UTF8.GetBytes(header));

            if (!matches)
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(new { title = "Missing or invalid CSRF token.", status = 403 });
                return;
            }

            await next();
        });
    }
}
