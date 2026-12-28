using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Azbakeya.Api.Health;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The step a Google signup is sent to.
///
/// Google gives a name and a confirmed address and nothing else, and an account without a phone
/// cannot be reached from its own listing. These tests hold the two halves of that: a new Google
/// account is sent to the completion step and lands where it was going once it is done or skipped,
/// and an account that already has both details is never asked.
/// </summary>
public class OnboardingApiTests : IClassFixture<GoogleApiFactory>
{
    private readonly GoogleApiFactory _factory;

    public OnboardingApiTests(GoogleApiFactory factory) => _factory = factory;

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

    /// <summary>
    /// The double-submit token every unsafe /api route requires. The browser sends the cookie and the
    /// header; a test has to do the same, which is also the proof the protection is on.
    /// </summary>
    private static async Task AddCsrfAsync(HttpClient browser)
    {
        var body = await browser.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        browser.DefaultRequestHeaders.Remove("X-CSRF-Token");
        browser.DefaultRequestHeaders.Add("X-CSRF-Token", body.GetProperty("csrfToken").GetString());
    }

    /// <summary>Completes a Google round trip in one browser and returns the landing URL.</summary>
    private static async Task<string> GoogleSignInAsync(HttpClient browser)
    {
        var start = await browser.GetAsync("/api/auth/google/start");
        var state = QueryValue(start.Headers.Location!.ToString(), "state");
        var callback = await browser.GetAsync($"/api/auth/google/callback?state={state}&code=test-code");
        Assert.Equal(HttpStatusCode.Redirect, callback.StatusCode);
        return callback.Headers.Location!.ToString();
    }

    [Fact]
    public async Task A_google_signup_lands_on_the_completion_step_not_the_dashboard()
    {
        var browser = NewBrowser();
        var landed = await GoogleSignInAsync(browser);

        Assert.StartsWith("http://localhost:3000/register/complete?returnTo=", landed);
        Assert.Equal("/dashboard", QueryValue(landed, "returnTo"));

        var state = await browser.GetFromJsonAsync<JsonElement>("/api/users/me/onboarding");
        Assert.True(state.GetProperty("needed").GetBoolean());
        var missing = state.GetProperty("missing").EnumerateArray().Select(item => item.GetString()).ToArray();
        Assert.Contains("phone", missing);
        // A fresh Google account is an individual, and an individual still says where they sell
        // from. The shop's relaxation is proved separately, in its own test.
        Assert.Contains("district", missing);

        // And the session knows it, so a page can redirect without another call.
        var me = await browser.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.True(me.GetProperty("user").GetProperty("needsOnboarding").GetBoolean());
    }

    [Fact]
    public async Task A_bookshop_that_signed_up_with_google_can_be_given_its_first_address()
    {
        // The shop he reported: finished as a bookshop, with a name, and no address. The picker used
        // to answer canChange=false for a null address, and the API refused it outright, so the field
        // was dead. The first address is not a change either: it must not spend the one change.
        var browser = NewBrowser();
        await GoogleSignInAsync(browser);
        await AddCsrfAsync(browser);

        var finished = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone = UniquePhone(),
            districtId = await FirstDistrictAsync(),
            accountType = "BOOKSTORE",
            storeName = "مكتبة العنوان",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.OK, finished.StatusCode);

        var before = await browser.GetFromJsonAsync<JsonElement>("/api/bookstores/me/slug");
        Assert.Equal(JsonValueKind.Null, before.GetProperty("slug").ValueKind);
        Assert.True(before.GetProperty("canChange").GetBoolean(), "a shop with no address may be given one");

        // A slug, once used, is taken for good, and the test database outlives a run: each run
        // asks for its own three addresses rather than the same one twice.
        var stem = "matbaat-" + Guid.NewGuid().ToString("N")[..8];
        var first = await browser.PutAsJsonAsync("/api/bookstores/me/slug", new { slug = stem + "-one" });
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var set = await first.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(stem + "-one", set.GetProperty("slug").GetString());

        // The first address did not spend the one change: one is still left.
        var after = await browser.GetFromJsonAsync<JsonElement>("/api/bookstores/me/slug");
        Assert.True(after.GetProperty("canChange").GetBoolean(), "the first address is not the one change");

        var second = await browser.PutAsJsonAsync("/api/bookstores/me/slug", new { slug = stem + "-two" });
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);

        var spent = await browser.GetFromJsonAsync<JsonElement>("/api/bookstores/me/slug");
        Assert.False(spent.GetProperty("canChange").GetBoolean(), "the one change has now been spent");

        var third = await browser.PutAsJsonAsync("/api/bookstores/me/slug", new { slug = stem + "-three" });
        Assert.Equal(HttpStatusCode.Conflict, third.StatusCode);
    }

    [Fact]
    public async Task Finishing_the_step_saves_the_phone_and_the_district_and_stops_asking()
    {
        var browser = NewBrowser();
        await GoogleSignInAsync(browser);
        await AddCsrfAsync(browser);

        var district = await FirstDistrictAsync();
        var phone = UniquePhone();

        var response = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone,
            districtId = district,
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("user").GetProperty("needsOnboarding").GetBoolean());
        Assert.Equal("+20" + phone[1..], body.GetProperty("user").GetProperty("phone").GetString());
        Assert.Equal(district, body.GetProperty("user").GetProperty("districtId").GetInt32());

        var state = await browser.GetFromJsonAsync<JsonElement>("/api/users/me/onboarding");
        Assert.False(state.GetProperty("needed").GetBoolean());

        var me = await browser.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.False(me.GetProperty("user").GetProperty("needsOnboarding").GetBoolean());
    }

    [Fact]
    public async Task A_bookshop_finishes_with_a_phone_and_a_name_and_no_address()
    {
        // He asked for this: on a shop account, the name, the shop's name, the phone and the email
        // are what finish it. The governorate and the district are offered and not required, and
        // the account is done without them rather than sent back to the step.
        var browser = NewBrowser();
        await GoogleSignInAsync(browser);
        await AddCsrfAsync(browser);

        var finished = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone = UniquePhone(),
            accountType = "BOOKSTORE",
            storeName = "مكتبة بلا عنوان",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.OK, finished.StatusCode);

        var body = await finished.Content.ReadFromJsonAsync<JsonElement>();
        var user = body.GetProperty("user");
        Assert.Equal("BOOKSTORE", user.GetProperty("accountType").GetString());
        Assert.False(user.GetProperty("needsOnboarding").GetBoolean());
        Assert.Equal(JsonValueKind.Null, user.GetProperty("districtId").ValueKind);

        // The step does not come back: no district is owed, so nothing is missing.
        var state = await browser.GetFromJsonAsync<JsonElement>("/api/users/me/onboarding");
        Assert.False(state.GetProperty("needed").GetBoolean());
        Assert.Empty(state.GetProperty("missing").EnumerateArray());

        // The shop exists and carries the name it was finished with, so it can go on to its
        // address when it is ready.
        var profile = await browser.GetFromJsonAsync<JsonElement>("/api/bookstores/me");
        Assert.Equal("مكتبة بلا عنوان", profile.GetProperty("profile").GetProperty("storeName").GetString());
    }

    [Fact]
    public async Task An_individual_still_says_where_they_sell_from()
    {
        // The relaxation is the shop's, not everyone's: an individual finishing without a district
        // is still refused, and still asked for one, exactly as before.
        var browser = NewBrowser();
        await GoogleSignInAsync(browser);
        await AddCsrfAsync(browser);

        var refused = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone = UniquePhone(),
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        var errors = await refused.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(errors.GetProperty("errors").TryGetProperty("district", out _));

        var state = await browser.GetFromJsonAsync<JsonElement>("/api/users/me/onboarding");
        Assert.True(state.GetProperty("needed").GetBoolean());
        var missing = state.GetProperty("missing").EnumerateArray().Select(item => item.GetString()).ToArray();
        Assert.Contains("district", missing);
    }

    [Fact]
    public async Task The_step_refuses_what_the_email_form_refuses()
    {
        var browser = NewBrowser();
        await GoogleSignInAsync(browser);
        await AddCsrfAsync(browser);

        var noPhone = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone = "",
            districtId = await FirstDistrictAsync(),
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.BadRequest, noPhone.StatusCode);
        var phoneErrors = await noPhone.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(phoneErrors.GetProperty("errors").TryGetProperty("phone", out _));

        var noDistrict = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone = "01012345678",
            districtId = (short)0,
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.BadRequest, noDistrict.StatusCode);

        var noTerms = await browser.PostAsJsonAsync("/api/users/me/onboarding", new
        {
            phone = UniquePhone(),
            districtId = await FirstDistrictAsync(),
            acceptedTerms = false
        });
        Assert.Equal(HttpStatusCode.BadRequest, noTerms.StatusCode);
        var termsErrors = await noTerms.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(termsErrors.GetProperty("errors").TryGetProperty("acceptedTerms", out _));

        // None of the refusals counted: the account is still owed the step.
        var state = await browser.GetFromJsonAsync<JsonElement>("/api/users/me/onboarding");
        Assert.True(state.GetProperty("needed").GetBoolean());
    }

    [Fact]
    public async Task Answering_later_is_remembered_and_does_not_close_anything()
    {
        var browser = NewBrowser();
        await GoogleSignInAsync(browser);
        await AddCsrfAsync(browser);

        var skip = await browser.PostAsync("/api/users/me/onboarding/skip", null);
        Assert.Equal(HttpStatusCode.NoContent, skip.StatusCode);

        var state = await browser.GetFromJsonAsync<JsonElement>("/api/users/me/onboarding");
        Assert.False(state.GetProperty("needed").GetBoolean());

        // Not blocked: the account still browses and still reads its own session.
        Assert.Equal(HttpStatusCode.OK, (await browser.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await browser.GetAsync("/api/listings?page=1&pageSize=1")).StatusCode);
    }

    [Fact]
    public async Task An_account_that_already_has_a_phone_and_a_district_is_never_asked()
    {
        var email = $"complete-{Guid.NewGuid():N}@example.com";
        var client = _factory.CreateClient();
        var registered = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Already Complete",
            email,
            password = "Passw0rd1",
            phone = UniquePhone(),
            districtId = await FirstDistrictAsync(),
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, registered.StatusCode);

        var user = await registered.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(user.GetProperty("user").GetProperty("id").GetString()!);
        Assert.False(user.GetProperty("user").GetProperty("needsOnboarding").GetBoolean());

        using var scope = _factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<IUserRepository>();
        var before = await users.FindByIdAsync(id, CancellationToken.None);
        Assert.NotNull(before);
        Assert.False(before!.NeedsOnboarding);

        // The same account reached by Google is not sent to the step either.
        var linked = await users.LinkOrCreateGoogleUserAsync(
            new GoogleUserInfo($"google-{Guid.NewGuid():N}", email, true, "Already Complete", null),
            DateTimeOffset.UtcNow, CancellationToken.None);
        Assert.Equal(GoogleLinkStatus.Linked, linked.Status);

        var after = await users.FindByIdAsync(id, CancellationToken.None);
        Assert.False(after!.NeedsOnboarding);
    }

    /// <summary>A valid Egyptian mobile that no earlier run of these tests has used.</summary>
    private static string UniquePhone()
    {
        var suffix = Random.Shared.Next(10_000_000, 99_999_999);
        return $"010{suffix}";
    }

    private async Task<short> FirstDistrictAsync()
    {
        using var scope = _factory.Services.CreateScope();
        var locations = scope.ServiceProvider.GetRequiredService<ILocationRepository>();
        var districts = await locations.GetAllDistrictsAsync(CancellationToken.None);
        return districts.First().Id;
    }
}

/// <summary>
/// The error counter behind /health/report.
///
/// The site had no way to tell anyone it was failing, so the smallest fix is a count of the 5xx
/// responses and a route that answers with it. These tests hold the counting rules: a 500 counts, a
/// 404 does not, and an exception that escapes a handler counts once.
/// </summary>
public class ErrorSignalTests
{
    private static ErrorSignalMiddleware Middleware(ErrorSignal signal, RequestDelegate next) =>
        new(next, signal, NullLogger<ErrorSignalMiddleware>.Instance);

    [Fact]
    public async Task A_500_is_counted_and_a_404_is_not()
    {
        var signal = new ErrorSignal();

        await Middleware(signal, context =>
        {
            context.Response.StatusCode = 500;
            return Task.CompletedTask;
        }).InvokeAsync(new DefaultHttpContext());

        await Middleware(signal, context =>
        {
            context.Response.StatusCode = 404;
            return Task.CompletedTask;
        }).InvokeAsync(new DefaultHttpContext());

        var (last15, lastHour, lastAt) = signal.Snapshot(DateTimeOffset.UtcNow);
        Assert.Equal(1, last15);
        Assert.Equal(1, lastHour);
        Assert.NotNull(lastAt);
    }

    [Fact]
    public async Task An_exception_that_escapes_is_counted_once_and_still_thrown()
    {
        var signal = new ErrorSignal();
        var middleware = Middleware(signal, _ => throw new InvalidOperationException("boom"));

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => middleware.InvokeAsync(new DefaultHttpContext()));

        var (last15, _, _) = signal.Snapshot(DateTimeOffset.UtcNow);
        Assert.Equal(1, last15);
    }

    [Fact]
    public async Task A_failure_older_than_the_window_stops_counting()
    {
        var signal = new ErrorSignal();
        var now = DateTimeOffset.UtcNow;

        signal.Record(500, "/api/thing", now.AddHours(-2));

        var (last15, lastHour, _) = signal.Snapshot(now);
        Assert.Equal(0, last15);
        Assert.Equal(0, lastHour);
    }
}

/// <summary>A stack with a real database, for the health report itself.</summary>
public sealed class HealthReportFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Postgres", ApiFactory.ConnectionString);
        builder.UseSetting("RateLimiting:AuthPermitLimit", "1000");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IGoogleOAuthClient>();
            services.AddSingleton<IGoogleOAuthClient, FakeGoogleOAuthClient>();
        });
    }
}

[Collection("serial-content-checks")]
public class HealthReportApiTests : IClassFixture<HealthReportFactory>
{
    private readonly HealthReportFactory _factory;

    public HealthReportApiTests(HealthReportFactory factory) => _factory = factory;

    [Fact]
    public async Task A_healthy_site_answers_200_with_the_counts_and_the_commit()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/health/report");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var report = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("ok", report.GetProperty("status").GetString());
        Assert.Equal("ok", report.GetProperty("database").GetString());
        Assert.Equal(0, report.GetProperty("errorsLast15Minutes").GetInt32());
        Assert.True(report.TryGetProperty("commit", out _));
    }
}
