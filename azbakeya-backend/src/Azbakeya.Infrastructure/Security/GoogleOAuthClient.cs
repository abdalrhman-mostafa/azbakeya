using System.Net.Http.Headers;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Azbakeya.Infrastructure.Security;

/// <summary>
/// The Google OAuth 2.0 authorization-code flow with PKCE, over plain HttpClient.
///
///   1. BuildAuthorizeUrl   sends the browser to Google with our client id, the exact redirect URI,
///                          the scopes openid/email/profile, a state, and the S256 challenge.
///   2. ExchangeCodeAsync   posts the code back with the PKCE verifier, server to server, and reads
///                          the profile from the userinfo endpoint.
///
/// The profile is read from Google over TLS in the same exchange that produced the token, so the
/// address is Google's, not something a caller supplied.
/// </summary>
public sealed class GoogleOAuthClient : IGoogleOAuthClient
{
    private const string AuthorizeEndpoint = "https://accounts.google.com/o/oauth2/v2/auth";
    private const string TokenEndpoint = "https://oauth2.googleapis.com/token";
    private const string UserInfoEndpoint = "https://openidconnect.googleapis.com/v1/userinfo";

    private readonly HttpClient _http;
    private readonly GoogleOptions _options;
    private readonly ILogger<GoogleOAuthClient> _logger;

    public GoogleOAuthClient(HttpClient http, IOptions<GoogleOptions> options, ILogger<GoogleOAuthClient> logger)
    {
        _http = http;
        _options = options.Value;
        _logger = logger;
    }

    public bool IsConfigured => _options.IsConfigured;

    public string BuildAuthorizeUrl(string state, string codeChallenge)
    {
        var query = new Dictionary<string, string>
        {
            ["client_id"] = _options.ClientId,
            ["redirect_uri"] = _options.RedirectUri,
            ["response_type"] = "code",
            ["scope"] = "openid email profile",
            ["state"] = state,
            ["code_challenge"] = codeChallenge,
            ["code_challenge_method"] = "S256",
            ["access_type"] = "online",
            ["prompt"] = "select_account",
            ["include_granted_scopes"] = "true"
        };

        var pairs = query.Select(pair => $"{Uri.EscapeDataString(pair.Key)}={Uri.EscapeDataString(pair.Value)}");
        return $"{AuthorizeEndpoint}?{string.Join("&", pairs)}";
    }

    public async Task<GoogleUserInfo?> ExchangeCodeAsync(string code, string codeVerifier, CancellationToken ct)
    {
        using var tokenRequest = new HttpRequestMessage(HttpMethod.Post, TokenEndpoint)
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["code"] = code,
                ["client_id"] = _options.ClientId,
                ["client_secret"] = _options.ClientSecret,
                ["redirect_uri"] = _options.RedirectUri,
                ["grant_type"] = "authorization_code",
                ["code_verifier"] = codeVerifier
            })
        };

        using var tokenResponse = await _http.SendAsync(tokenRequest, ct);
        var tokenBody = await tokenResponse.Content.ReadAsStringAsync(ct);

        if (!tokenResponse.IsSuccessStatusCode)
        {
            _logger.LogWarning("Google token exchange failed with {Status}: {Body}",
                (int)tokenResponse.StatusCode, Truncate(tokenBody));
            return null;
        }

        string? accessToken;
        try
        {
            using var document = JsonDocument.Parse(tokenBody);
            accessToken = document.RootElement.TryGetProperty("access_token", out var value)
                ? value.GetString()
                : null;
        }
        catch (JsonException)
        {
            _logger.LogWarning("Google token response was not JSON.");
            return null;
        }

        if (string.IsNullOrWhiteSpace(accessToken)) return null;

        using var profileRequest = new HttpRequestMessage(HttpMethod.Get, UserInfoEndpoint);
        profileRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        using var profileResponse = await _http.SendAsync(profileRequest, ct);
        if (!profileResponse.IsSuccessStatusCode)
        {
            _logger.LogWarning("Google userinfo failed with {Status}", (int)profileResponse.StatusCode);
            return null;
        }

        using var profile = JsonDocument.Parse(await profileResponse.Content.ReadAsStringAsync(ct));
        var root = profile.RootElement;

        var sub = root.TryGetProperty("sub", out var subValue) ? subValue.GetString() : null;
        var email = root.TryGetProperty("email", out var emailValue) ? emailValue.GetString() : null;
        if (string.IsNullOrWhiteSpace(sub) || string.IsNullOrWhiteSpace(email)) return null;

        var verified = root.TryGetProperty("email_verified", out var verifiedValue)
                       && verifiedValue.ValueKind == JsonValueKind.True;

        var name = root.TryGetProperty("name", out var nameValue) ? nameValue.GetString() : null;
        var picture = root.TryGetProperty("picture", out var pictureValue) ? pictureValue.GetString() : null;

        return new GoogleUserInfo(
            sub!,
            email!.Trim(),
            verified,
            string.IsNullOrWhiteSpace(name) ? email!.Split('@')[0] : name!,
            picture);
    }

    private static string Truncate(string value) =>
        value.Length <= 300 ? value : value[..300];
}
