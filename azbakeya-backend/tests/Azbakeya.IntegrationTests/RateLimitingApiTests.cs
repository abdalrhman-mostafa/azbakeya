using System.Net;
using System.Net.Http.Json;
using Azbakeya.Api.Middleware;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The auth limiter counts per route and per client address. One bucket for the whole site meant a
/// burst on one route locked every other route for everyone, and a shared proxy address put every
/// visitor in the same budget. These tests prove the buckets are separate, that a configured proxy's
/// X-Forwarded-For is believed, and that a peer which is not a configured proxy cannot buy a fresh
/// bucket by writing one.
/// </summary>
public class RateLimitingApiTests
{
    private static object Body() => new
    {
        fullName = "Nour Abdelrahman",
        email = $"limit-{Guid.NewGuid():N}@example.com",
        password = "Passw0rd1",
        accountType = "INDIVIDUAL",
        acceptedTerms = true
    };

    private static HttpRequestMessage Register(string? peer = null, string? forwardedFor = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/register")
        {
            Content = JsonContent.Create(Body())
        };
        if (peer is not null) request.Headers.Add(PeerHeader, peer);
        if (forwardedFor is not null) request.Headers.Add("X-Forwarded-For", forwardedFor);
        return request;
    }

    /// <summary>The test host has no socket; this header stands in for the peer address.</summary>
    private const string PeerHeader = "X-Test-Peer";

    [Fact]
    public async Task Each_Auth_Route_Keeps_Its_Own_Budget()
    {
        // A factory of its own: the limiter counts per host, so a shared one would leak between tests.
        using var factory = new StrictRateLimitFactory();
        var client = factory.CreateClient();

        for (var attempt = 0; attempt < 3; attempt++)
        {
            var created = await client.PostAsJsonAsync("/api/auth/register", Body());
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }

        // The register budget is spent...
        Assert.Equal(HttpStatusCode.TooManyRequests,
            (await client.PostAsJsonAsync("/api/auth/register", Body())).StatusCode);

        // ...and login, a different route, still answers instead of returning 429.
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = "nobody@example.com", password = "WrongPass1" });
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
    }

    [Fact]
    public async Task A_Peer_That_Is_Not_A_Configured_Proxy_Cannot_Spoof_Its_Address()
    {
        using var factory = new StrictRateLimitFactory();
        var client = factory.CreateClient();

        // 198.51.100.7 is not loopback and is not named in Proxy:KnownProxies, so the header it
        // writes must be ignored and every request must land in the same bucket.
        var statuses = new List<HttpStatusCode>();
        for (var attempt = 0; attempt < 4; attempt++)
        {
            statuses.Add((await client.SendAsync(Register("198.51.100.7", $"203.0.113.{attempt + 1}"))).StatusCode);
        }

        Assert.Equal(HttpStatusCode.Created, statuses[0]);
        Assert.Equal(HttpStatusCode.TooManyRequests, statuses[3]);
    }

    [Fact]
    public async Task A_Configured_Proxy_Address_Is_Believed()
    {
        // Loopback is the default trusted proxy: that is the documented setup, where the Next server
        // forwards from 127.0.0.1 and the visitor's address is the one it wrote.
        using var factory = new StrictRateLimitFactory();
        var client = factory.CreateClient();

        var statuses = new List<HttpStatusCode>();
        for (var attempt = 0; attempt < 4; attempt++)
        {
            statuses.Add((await client.SendAsync(Register("127.0.0.1", $"203.0.113.{attempt + 1}"))).StatusCode);
        }

        // Four different forwarded addresses are four different clients, so nothing is throttled.
        Assert.All(statuses, status => Assert.Equal(HttpStatusCode.Created, status));
    }

    [Theory]
    [InlineData("10.0.0.0/8", true)]
    [InlineData("172.16.0.0/12", true)]
    [InlineData(" 127.0.0.1/32 ", true)]
    [InlineData("::1/128", true)]
    [InlineData("0.0.0.0/0", true)]
    [InlineData("10.0.0.0", false)]
    [InlineData("10.0.0.0/33", false)]
    [InlineData("::1/129", false)]
    [InlineData("not-an-address/8", false)]
    [InlineData("", false)]
    public void Proxy_Networks_Are_Parsed_Or_Rejected(string value, bool expected)
    {
        Assert.Equal(expected, ProxyNetworks.TryParse(value, out _));
    }
}

/// <summary>
/// Sets the peer address from a test header before the app's own middleware runs, because TestServer
/// has no socket to take it from. Without it, every request would look like it came from the test
/// host's default peer and the trust boundary could not be tested at all.
/// </summary>
public sealed class PeerAddressStartupFilter : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (context, following) =>
        {
            if (context.Request.Headers.TryGetValue("X-Test-Peer", out var peer) &&
                IPAddress.TryParse(peer, out var address))
            {
                context.Connection.RemoteIpAddress = address;
            }
            await following();
        });
        next(app);
    };
}

/// <summary>The real limiter, with a budget small enough to fill inside a test.</summary>
public sealed class StrictRateLimitFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Postgres", "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres");
        builder.UseSetting("RateLimiting:AuthPermitLimit", "3");
        builder.ConfigureServices(services =>
            services.AddSingleton<IStartupFilter, PeerAddressStartupFilter>());
    }
}
