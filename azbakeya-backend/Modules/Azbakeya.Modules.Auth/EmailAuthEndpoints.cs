using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Auth;

public sealed record TokenRequest(string? Token);
public sealed record ForgotPasswordRequest(string? Email);
public sealed record ResetPasswordRequest(string? Token, string? Password);

/// <summary>
/// The four endpoints behind the two emailed links. None of them reveals whether an address has an
/// account, and none of them accepts a token twice.
/// </summary>
public static class EmailAuthEndpoints
{
    public static IEndpointRouteBuilder MapEmailAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth").WithTags("Authentication");

        // Send (or resend) the confirmation link to the signed-in user's own address.
        group.MapPost("/email/verify/request", async (HttpContext http, EmailAuthService service,
            IUserRepository users, CancellationToken ct) =>
        {
            if (!Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
                return Results.Unauthorized();

            var user = await users.FindByIdAsync(userId, ct);
            if (user is null) return Results.Unauthorized();
            if (user.EmailVerifiedAt is not null)
                return Results.Ok(new { sent = false, alreadyVerified = true });

            var sent = await service.SendVerificationAsync(
                user, http.Connection.RemoteIpAddress?.ToString(), ct);

            return Results.Ok(new { sent, alreadyVerified = false });
        }).RequireAuthorization().RequireRateLimiting("auth").WithName("RequestEmailVerification");

        // The link itself. Anyone holding the token may confirm: that is what the token is for.
        group.MapPost("/email/verify/confirm", async (TokenRequest request, EmailAuthService service, CancellationToken ct) =>
        {
            var confirmed = await service.ConfirmVerificationAsync(request.Token, ct);
            return confirmed
                ? Results.Ok(new { emailVerified = true })
                : Results.ValidationProblem(Problem("token",
                    "This link has already been used or has expired. Ask for a new one."));
        }).WithName("ConfirmEmail");

        // Always 202 with the same sentence, whether or not the address is registered.
        group.MapPost("/password/forgot", async (ForgotPasswordRequest request, HttpContext http,
            EmailAuthService service, CancellationToken ct) =>
        {
            await service.RequestPasswordResetAsync(
                request.Email, http.Connection.RemoteIpAddress?.ToString(), ct);

            return Results.Json(new
            {
                message = "If that address has an Azbakeya account, a reset link is on its way."
            }, statusCode: StatusCodes.Status202Accepted);
        }).RequireRateLimiting("auth").WithName("ForgotPassword");

        group.MapPost("/password/reset", async (ResetPasswordRequest request, EmailAuthService service, CancellationToken ct) =>
        {
            var status = await service.ResetPasswordAsync(request.Token, request.Password, ct);
            return status switch
            {
                PasswordResetStatus.Done => Results.Ok(new { reset = true }),
                PasswordResetStatus.WeakPassword => Results.ValidationProblem(Problem(
                    "password", AuthValidator.ValidatePassword(request.Password)
                                ?? "Choose a password with at least 8 characters, a letter and a digit.")),
                _ => Results.ValidationProblem(Problem("token",
                    "This link has already been used or has expired. Ask for a new one."))
            };
        }).RequireRateLimiting("auth").WithName("ResetPassword");

        return app;
    }

    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };
}
