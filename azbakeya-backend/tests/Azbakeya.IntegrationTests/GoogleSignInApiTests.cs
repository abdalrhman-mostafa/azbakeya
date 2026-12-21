using System.Net;
using Azbakeya.Application.Abstractions;
using Azbakeya.Modules.Auth;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// Google sign-in has two guards: the state row in the database, and a cookie on the browser that
/// started the round trip. The row alone is not enough — a callback link minted by an attacker works
/// in a victim's browser and signs them into the attacker's account (login CSRF), which is what these
/// tests hold shut.
/// </summary>
public class GoogleSignInApiTests : IClassFixture<GoogleApiFactory>
{
    private readonly GoogleApiFactory _factory;

    public GoogleSignInApiTests(GoogleApiFactory factory) => _factory = factory;

    private HttpClient NewBrowser() =>
        _factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

    private static string QueryValue(string url, string name)
    {
        var query = new Uri(url).Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries);
        foreach (var pair in query)
        {
            var parts = pair.Split('=', 2);
            if (parts.Length == 2 && parts[0] == name) return Uri.UnescapeDataString(parts[1]);
        }
        return string.Empty;
    }

    private static string SetCookies(HttpResponseMessage response) =>
        string.Join("; ", response.Headers.TryGetValues("Set-Cookie", out var values) ? values : Array.Empty<string>());

    [Fact]
    public async Task Start_Sets_A_State_Cookie_That_Matches_The_Redirect()
    {
        var browser = NewBrowser();
        var response = await browser.GetAsync("/api/auth/google/start");

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        var state = QueryValue(response.Headers.Location!.ToString(), "state");
        Assert.False(string.IsNullOrEmpty(state));

        var cookie = SetCookies(response);
        Assert.Contains($"{GoogleAuthEndpoints.StateCookie}={state}", cookie);
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task A_Callback_That_Did_Not_Start_In_This_Browser_Signs_Nobody_In()
    {
        // The round trip starts in one browser...
        var starter = NewBrowser();
        var start = await starter.GetAsync("/api/auth/google/start");
        var state = QueryValue(start.Headers.Location!.ToString(), "state");

        // ...and the callback arrives in another, which holds the same state in the URL but not the
        // cookie. The state row exists and is unused, so only the cookie check can stop this.
        var victim = NewBrowser();
        var callback = await victim.GetAsync($"/api/auth/google/callback?state={state}&code=test-code");

        Assert.Equal(HttpStatusCode.Redirect, callback.StatusCode);
        Assert.Equal("http://localhost:3000/login?google=failed", callback.Headers.Location!.ToString());
        Assert.DoesNotContain("azb_session", SetCookies(callback));
        Assert.Equal(HttpStatusCode.Unauthorized, (await victim.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task A_Callback_With_The_Wrong_State_In_The_Cookie_Is_Refused()
    {
        var starter = NewBrowser();
        var start = await starter.GetAsync("/api/auth/google/start");
        var state = QueryValue(start.Headers.Location!.ToString(), "state");

        // A browser with no cookie jar of its own, so the only cookie on the request is the wrong one.
        var other = NewBrowser();
        var request = new HttpRequestMessage(HttpMethod.Get, $"/api/auth/google/callback?state={state}&code=test-code");
        request.Headers.Add("Cookie", $"{GoogleAuthEndpoints.StateCookie}=not-the-same-state");
        var callback = await other.SendAsync(request);

        Assert.Equal("http://localhost:3000/login?google=failed", callback.Headers.Location!.ToString());
        Assert.DoesNotContain("azb_session", SetCookies(callback));
    }

    [Fact]
    public async Task The_Browser_That_Started_The_Round_Trip_Is_Signed_In()
    {
        var browser = NewBrowser();
        var start = await browser.GetAsync("/api/auth/google/start");
        var state = QueryValue(start.Headers.Location!.ToString(), "state");

        var callback = await browser.GetAsync($"/api/auth/google/callback?state={state}&code=test-code");

        Assert.Equal(HttpStatusCode.Redirect, callback.StatusCode);
        // A Google signup creates the account and signs the browser in, then asks for the details
        // Google never provides before it lets the person loose on the site. The landing page is
        // kept, so finishing the step goes where the sign-in was headed.
        Assert.StartsWith("http://localhost:3000/register/complete?returnTo=", callback.Headers.Location!.ToString());
        Assert.Contains("azb_session", SetCookies(callback));
        Assert.Equal(HttpStatusCode.OK, (await browser.GetAsync("/api/auth/me")).StatusCode);

        // The state is spent: the same link cannot be replayed in the same browser.
        var replay = await browser.GetAsync($"/api/auth/google/callback?state={state}&code=test-code");
        Assert.Equal("http://localhost:3000/login?google=failed", replay.Headers.Location!.ToString());
    }
}

/// <summary>A Google client that needs no network and no credentials.</summary>
public sealed class FakeGoogleOAuthClient : IGoogleOAuthClient
{
    public bool IsConfigured => true;

    public string BuildAuthorizeUrl(string state, string codeChallenge) =>
        $"https://accounts.google.com/o/oauth2/v2/auth?state={state}&code_challenge={codeChallenge}";

    public Task<GoogleUserInfo?> ExchangeCodeAsync(string code, string codeVerifier, CancellationToken ct) =>
        Task.FromResult<GoogleUserInfo?>(new GoogleUserInfo(
            ProviderUserId: $"google-{Guid.NewGuid():N}",
            Email: $"google-{Guid.NewGuid():N}@example.com",
            EmailVerified: true,
            FullName: "Google Tester",
            PictureUrl: null));
}

public sealed class GoogleApiFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Postgres", "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres");
        builder.UseSetting("RateLimiting:AuthPermitLimit", "1000");
        builder.UseSetting("Google:FrontendOrigin", "http://localhost:3000");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IGoogleOAuthClient>();
            services.AddSingleton<IGoogleOAuthClient, FakeGoogleOAuthClient>();
        });
    }
}
