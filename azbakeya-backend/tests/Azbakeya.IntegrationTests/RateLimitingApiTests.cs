using System.Net;
using System.Net.Http.Json;
using Azbakeya.Api.Middleware;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The auth limiter counts per route and per client address. One bucket for the whole site meant a
/// burst on one route locked every other route for everyone, and a shared proxy address put every
/// visitor in the same budget. These tests prove the buckets are separate and that a client cannot
/// open a fresh one by claiming an address in X-Forwarded-For.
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
    public async Task A_Spoofed_Forwarded_Header_Does_Not_Open_A_New_Budget()
    {
        using var factory = new StrictRateLimitFactory();
        var client = factory.CreateClient();

        // Every request claims a different client address. The test host's peer is not a configured
        // proxy, so the header must be ignored and the same bucket must fill up.
        var statuses = new List<HttpStatusCode>();
        for (var attempt = 0; attempt < 4; attempt++)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/register")
            {
                Content = JsonContent.Create(Body())
            };
            request.Headers.Add("X-Forwarded-For", $"203.0.113.{attempt + 1}");
            statuses.Add((await client.SendAsync(request)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.Created, statuses[0]);
        Assert.Equal(HttpStatusCode.TooManyRequests, statuses[3]);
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

/// <summary>The real limiter, with a budget small enough to fill inside a test.</summary>
public sealed class StrictRateLimitFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Postgres", "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres");
        builder.UseSetting("RateLimiting:AuthPermitLimit", "3");
    }
}
