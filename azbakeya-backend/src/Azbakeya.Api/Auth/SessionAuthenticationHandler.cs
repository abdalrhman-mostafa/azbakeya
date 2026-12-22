using System.Security.Claims;
using System.Text.Encodings.Web;
using Azbakeya.Application.Abstractions;
using Azbakeya.Modules.Auth;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Azbakeya.Api.Auth;

/// <summary>
/// Authenticates a request from the HttpOnly session cookie. The cookie carries a random
/// token; only its SHA-256 hash is stored. Account status is re-checked on every request,
/// so a suspension takes effect immediately.
/// </summary>
public sealed class SessionAuthenticationHandler : AuthenticationHandler<AuthenticationSchemeOptions>
{
    public const string SchemeName = "Session";

    private readonly ISessionRepository _sessions;
    private readonly IUserRepository _users;
    private readonly ISessionTokenService _tokens;
    private readonly IClock _clock;

    public SessionAuthenticationHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder,
        ISessionRepository sessions,
        IUserRepository users,
        ISessionTokenService tokens,
        IClock clock)
        : base(options, logger, encoder)
    {
        _sessions = sessions;
        _users = users;
        _tokens = tokens;
        _clock = clock;
    }

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Cookies.TryGetValue(AuthEndpoints.SessionCookie, out var token) || string.IsNullOrWhiteSpace(token))
            return AuthenticateResult.NoResult();

        var session = await _sessions.FindActiveAsync(_tokens.Hash(token), _clock.UtcNow, Context.RequestAborted);
        if (session is null) return AuthenticateResult.Fail("Session expired or revoked.");

        var user = await _users.FindByIdAsync(session.UserId, Context.RequestAborted);
        if (user is null || !user.CanSignIn) return AuthenticateResult.Fail("Account is not active.");

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.FullName),
            new("account_type", user.AccountType.ToString()),
            new("account_status", user.AccountStatus.ToString()),
            new("email_verified", (user.EmailVerifiedAt is not null).ToString().ToLowerInvariant()),
            new("created_at", user.CreatedAt.ToString("O")),
            new("needs_onboarding", user.NeedsOnboarding.ToString().ToLowerInvariant()),
            // A Google-only account has no password, and the profile page asks for one only when
            // there is one to ask for.
            new("has_password", (user.PasswordHash is not null).ToString().ToLowerInvariant()),
            // The language the account reads in, read fresh with the rest of the row, so a change
            // made a moment ago is what the next page load reports.
            new("language", user.PreferredLanguage),
            new("session_id", session.SessionId.ToString())
        };

        if (user.Email is not null) claims.Add(new Claim(ClaimTypes.Email, user.Email));
        if (user.Phone is not null) claims.Add(new Claim("phone", user.Phone));
        if (user.DistrictId is { } district) claims.Add(new Claim("district_id", district.ToString()));
        if (user.WhatsappNumber is not null) claims.Add(new Claim("whatsapp", user.WhatsappNumber));
        if (user.FacebookUrl is not null) claims.Add(new Claim("facebook", user.FacebookUrl));

        var identity = new ClaimsIdentity(claims, SchemeName);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }
}
