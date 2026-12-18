namespace Azbakeya.Infrastructure.Security;

/// <summary>
/// Google sign-in settings. All three come from the environment and none of them has a default:
/// with any of them empty the Google routes answer 503 and say so, and the rest of the API is
/// unaffected.
/// </summary>
public sealed class GoogleOptions
{
    public string ClientId { get; init; } = "";
    public string ClientSecret { get; init; } = "";

    /// <summary>
    /// Must match the redirect URI registered in Google Cloud Console exactly. It is the frontend
    /// origin plus /api/auth/google/callback, because Next rewrites /api/* to the API and the
    /// session cookie has to be set on the origin the browser is using.
    /// </summary>
    public string RedirectUri { get; init; } = "";

    /// <summary>
    /// Where the callback sends the browser afterwards. Empty means a relative redirect, which is
    /// right when the callback is reached through the frontend origin.
    /// </summary>
    public string FrontendOrigin { get; init; } = "";

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(ClientId)
        && !string.IsNullOrWhiteSpace(ClientSecret)
        && !string.IsNullOrWhiteSpace(RedirectUri);
}
