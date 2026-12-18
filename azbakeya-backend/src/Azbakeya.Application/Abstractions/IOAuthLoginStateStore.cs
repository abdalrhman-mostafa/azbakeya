namespace Azbakeya.Application.Abstractions;

/// <summary>A Google sign-in round trip that has started but not yet come back.</summary>
public sealed record OAuthLoginState(string State, string CodeVerifier, string? ReturnTo);

/// <summary>
/// Holds the `state` and the PKCE verifier between the redirect to Google and the callback, so the
/// callback can prove the round trip started on this server. Rows are single use and expire.
/// </summary>
public interface IOAuthLoginStateStore
{
    Task CreateAsync(string state, string codeVerifier, string? returnTo, DateTimeOffset expiresAt, CancellationToken ct);

    /// <summary>Returns the row once and marks it consumed. Null when unknown, used or expired.</summary>
    Task<OAuthLoginState?> ConsumeAsync(string state, DateTimeOffset now, CancellationToken ct);
}

/// <summary>What Google says about the person who just signed in.</summary>
public sealed record GoogleUserInfo(
    string ProviderUserId,
    string Email,
    bool EmailVerified,
    string FullName,
    string? PictureUrl);

/// <summary>
/// The Google endpoints, behind an interface so the API can be built and tested with no Google
/// credentials and no network: GoogleOAuthClient is the real one, and a test supplies its own.
/// </summary>
public interface IGoogleOAuthClient
{
    bool IsConfigured { get; }

    /// <summary>The URL the browser is sent to, including the PKCE challenge.</summary>
    string BuildAuthorizeUrl(string state, string codeChallenge);

    /// <summary>
    /// Trades the code for tokens and reads the profile. Null when Google refuses the exchange or
    /// the profile has no usable email.
    /// </summary>
    Task<GoogleUserInfo?> ExchangeCodeAsync(string code, string codeVerifier, CancellationToken ct);
}
