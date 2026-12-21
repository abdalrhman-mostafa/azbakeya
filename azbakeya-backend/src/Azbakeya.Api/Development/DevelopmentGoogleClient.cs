using Azbakeya.Application.Abstractions;

namespace Azbakeya.Api.Development;

/// <summary>
/// A Google that needs no network, for walking the sign-in flow on a local stack.
///
/// Google's own round trip cannot be completed without a real Google account, which means the only
/// way to see what a Google signup actually sees is to replace the two network calls and keep
/// everything else: the state row, the state cookie, the PKCE verifier, the account rules, the
/// session cookie and the redirects are all the real ones.
///
/// Two guards keep this out of production, and both must hold: the environment must be Development,
/// and Google:UseFakeClient must be true. compose.prod.yml sets ASPNETCORE_ENVIRONMENT=Production,
/// so the second cannot be reached there even if the first were misconfigured.
/// </summary>
public sealed class DevelopmentGoogleClient : IGoogleOAuthClient
{
    private readonly IConfiguration _config;

    public DevelopmentGoogleClient(IConfiguration config) => _config = config;

    public bool IsConfigured => true;

    /// <summary>
    /// Sends the browser straight back to our own callback, which is what Google does after the
    /// person picks an account. No network, no consent screen.
    /// </summary>
    public string BuildAuthorizeUrl(string state, string codeChallenge)
    {
        var redirect = _config["Google:RedirectUri"];
        var target = string.IsNullOrWhiteSpace(redirect)
            ? $"/api/auth/google/callback"
            : redirect;

        return $"{target}?state={Uri.EscapeDataString(state)}&code=development-code";
    }

    /// <summary>
    /// The profile the next step sees. Google:FakeEmail and Google:FakeName set it, so a run can be
    /// repeated with a fresh address instead of colliding with the account the last run created.
    /// </summary>
    public Task<GoogleUserInfo?> ExchangeCodeAsync(string code, string codeVerifier, CancellationToken ct)
    {
        var email = _config["Google:FakeEmail"];
        if (string.IsNullOrWhiteSpace(email)) email = "google-signup@example.com";

        var name = _config["Google:FakeName"];
        if (string.IsNullOrWhiteSpace(name)) name = "Google Signup";

        return Task.FromResult<GoogleUserInfo?>(new GoogleUserInfo(
            ProviderUserId: $"development-{email.ToLowerInvariant()}",
            Email: email,
            EmailVerified: true,
            FullName: name,
            PictureUrl: null));
    }
}
