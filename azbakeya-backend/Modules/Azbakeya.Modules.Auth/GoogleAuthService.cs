using System.Security.Cryptography;
using System.Text;
using Azbakeya.Application.Abstractions;

namespace Azbakeya.Modules.Auth;

public enum GoogleSignInStatus
{
    SignedIn,
    /// <summary>Google did not confirm the address, so nothing was linked.</summary>
    EmailUnverified,
    /// <summary>The round trip could not be completed: bad state, refused code, network.</summary>
    Failed,
    NotConfigured
}

public sealed record GoogleSignInResult(
    GoogleSignInStatus Status,
    string? SessionToken,
    string? ReturnTo,
    Guid? UserId,
    /// <summary>True when the account still owes the registration details Google never asks for.</summary>
    bool NeedsOnboarding = false);

/// <summary>Where to send the browser, and the state that must come back with it.</summary>
public sealed record GoogleStart(string Url, string State);

/// <summary>
/// Google sign-in: the start, the callback, and the one rule that decides what happens when the
/// address Google returns already belongs to an account.
///
///   * a Google identity we have seen before      -> that account, signed in
///   * a Google-confirmed address we know         -> linked, and the address marked verified
///   * a Google address it will not confirm       -> refused. Nothing linked, nothing created.
///   * an address we do not know                  -> a new individual account, created verified
///
/// The middle rule is the one that matters: without it, anyone who made a Google account with
/// someone else's address could sign into that person's Azbakeya account.
/// </summary>
public sealed class GoogleAuthService
{
    /// <summary>How long a round trip may take, and how long the browser's state cookie lives.</summary>
    public static readonly TimeSpan StateLifetime = TimeSpan.FromMinutes(10);

    private readonly IGoogleOAuthClient _google;
    private readonly IOAuthLoginStateStore _states;
    private readonly IUserRepository _users;
    private readonly AuthService _auth;
    private readonly IClock _clock;

    public GoogleAuthService(
        IGoogleOAuthClient google,
        IOAuthLoginStateStore states,
        IUserRepository users,
        AuthService auth,
        IClock clock)
    {
        _google = google;
        _states = states;
        _users = users;
        _auth = auth;
        _clock = clock;
    }

    public bool IsConfigured => _google.IsConfigured;

    /// <summary>
    /// Registers a round trip and returns the URL to send the browser to, together with the state it
    /// minted. The caller puts the state in a cookie on this browser as well as in the URL, so the
    /// callback can tell a round trip that started here from one that started somewhere else.
    /// </summary>
    public async Task<GoogleStart?> StartAsync(string? returnTo, CancellationToken ct)
    {
        if (!_google.IsConfigured) return null;

        var state = RandomToken(24);
        var verifier = RandomToken(48);
        var challenge = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));

        await _states.CreateAsync(state, verifier, SafeReturnTo(returnTo), _clock.UtcNow.Add(StateLifetime), ct);
        return new GoogleStart(_google.BuildAuthorizeUrl(state, challenge), state);
    }

    public async Task<GoogleSignInResult> CompleteAsync(
        string? state, string? code, string? error, string? userAgent, string? ip, CancellationToken ct)
    {
        if (!_google.IsConfigured) return new GoogleSignInResult(GoogleSignInStatus.NotConfigured, null, null, null);

        if (!string.IsNullOrWhiteSpace(error))
            return new GoogleSignInResult(GoogleSignInStatus.Failed, null, null, null);

        if (string.IsNullOrWhiteSpace(state) || string.IsNullOrWhiteSpace(code))
            return new GoogleSignInResult(GoogleSignInStatus.Failed, null, null, null);

        var round = await _states.ConsumeAsync(state, _clock.UtcNow, ct);
        if (round is null) return new GoogleSignInResult(GoogleSignInStatus.Failed, null, null, null);

        var identity = await _google.ExchangeCodeAsync(code, round.CodeVerifier, ct);
        if (identity is null)
            return new GoogleSignInResult(GoogleSignInStatus.Failed, null, round.ReturnTo, null);

        var link = await _users.LinkOrCreateGoogleUserAsync(identity, _clock.UtcNow, ct);
        if (link.Status == GoogleLinkStatus.EmailUnverified || link.UserId is not { } userId)
            return new GoogleSignInResult(GoogleSignInStatus.EmailUnverified, null, round.ReturnTo, null);

        var outcome = await _auth.SignInByUserIdAsync(userId, userAgent, ip, ct);
        if (!outcome.Succeeded || outcome.SessionToken is null)
            return new GoogleSignInResult(GoogleSignInStatus.Failed, null, round.ReturnTo, userId);

        // A Google signup creates the account and signs the person in, but it never asked for a phone
        // or a district. Those are what make the account usable, so the callback sends them to the
        // step that asks, once, and comes back here afterwards.
        var needsOnboarding = outcome.User?.NeedsOnboarding ?? false;

        return new GoogleSignInResult(
            GoogleSignInStatus.SignedIn, outcome.SessionToken, round.ReturnTo, userId, needsOnboarding);
    }

    /// <summary>Only a path on this site is a legal place to land: never another host.</summary>
    public static string SafeReturnTo(string? returnTo)
    {
        if (string.IsNullOrWhiteSpace(returnTo)) return "/dashboard";
        var value = returnTo.Trim();
        if (!value.StartsWith('/')) return "/dashboard";
        if (value.StartsWith("//", StringComparison.Ordinal)) return "/dashboard";
        if (value.Contains('\\') || value.Contains(':')) return "/dashboard";
        return value;
    }

    private static string RandomToken(int bytes) => Base64Url(RandomNumberGenerator.GetBytes(bytes));

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');
}
