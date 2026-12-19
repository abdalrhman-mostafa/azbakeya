using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;

namespace Azbakeya.Api.Middleware;

/// <summary>
/// Turns the framework's empty 403 into something the site can act on.
///
/// A policy failure normally answers with a status code and no body, which the sell form shows as
/// "Request failed (403)" - no hint that the account is fine and the address is not confirmed, and
/// no way to ask for the mail again. Only the verified-email policy is rewritten; every other
/// failure keeps the framework's answer.
/// </summary>
public sealed class EmailVerificationResultHandler : IAuthorizationMiddlewareResultHandler
{
    private readonly AuthorizationMiddlewareResultHandler _default = new();

    public async Task HandleAsync(RequestDelegate next, HttpContext context, AuthorizationPolicy policy,
        PolicyAuthorizationResult authorizeResult)
    {
        if (authorizeResult.Forbidden && RequiresVerifiedEmail(context))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new
            {
                title = "Confirm your email address first",
                status = StatusCodes.Status403Forbidden,
                detail = "Posting a listing, messaging a seller and proposing an exchange need a confirmed email " +
                         "address. Open your profile to send the confirmation link again.",
                code = "email_unverified"
            });
            return;
        }

        await _default.HandleAsync(next, context, policy, authorizeResult);
    }

    /// <summary>
    /// Whether the endpoint being called asks for the verified-email policy. The failure result does
    /// not name the policy that failed, so the endpoint's own metadata is the only place to look.
    /// </summary>
    private static bool RequiresVerifiedEmail(HttpContext context) =>
        context.GetEndpoint()?.Metadata.GetOrderedMetadata<IAuthorizeData>()
            .Any(data => string.Equals(data.Policy, Policies.VerifiedEmail, StringComparison.Ordinal)) == true;
}
