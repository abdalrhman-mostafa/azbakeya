using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

public class AuthApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;
    public AuthApiTests(ApiFactory factory) => _factory = factory;

    private static string Email() => $"test-{Guid.NewGuid():N}@example.com";
    private static object Body(string email, bool terms = true) => new
    {
        fullName = "Nour Abdelrahman", email, password = "Passw0rd1", accountType = "INDIVIDUAL", acceptedTerms = terms
    };

    private static async Task<string> Csrf(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    [Fact]
    public async Task Health_And_Ready_Return_Ok()
    {
        var client = _factory.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health/ready")).StatusCode);
    }

    [Fact]
    public async Task Health_Names_The_Commit_So_A_Curl_Settles_What_Is_Live()
    {
        var client = _factory.CreateClient();
        var body = JsonDocument.Parse(await client.GetStringAsync("/health")).RootElement;
        Assert.Equal("ok", body.GetProperty("status").GetString());
        // The deploy passes Build__Commit; a run with no deploy behind it says so rather than lying.
        Assert.Equal("unknown", body.GetProperty("commit").GetString());
    }

    [Fact]
    public async Task Register_Then_Me_Returns_The_User()
    {
        var client = _factory.CreateClient();
        var email = Email();
        var register = await client.PostAsJsonAsync("/api/auth/register", Body(email));
        Assert.Equal(HttpStatusCode.Created, register.StatusCode);
        Assert.Contains("azb_session", register.Headers.GetValues("Set-Cookie").First());

        var me = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var body = await me.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(email, body.GetProperty("user").GetProperty("email").GetString());
    }

    [Fact]
    public async Task Session_Answers_A_Visitor_With_No_Session_Without_An_Error()
    {
        // The site asks this on every page load. An anonymous visitor has to get a 200 saying
        // nobody is signed in, or every page leaves a failed request in the browser console.
        var anonymous = _factory.CreateClient();
        var response = await anonymous.GetAsync("/api/auth/session");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(JsonValueKind.Null, body.GetProperty("user").ValueKind);

        var client = _factory.CreateClient();
        var email = Email();
        await client.PostAsJsonAsync("/api/auth/register", Body(email));
        var signedIn = await (await client.GetAsync("/api/auth/session")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(email, signedIn.GetProperty("user").GetProperty("email").GetString());
    }

    [Fact]
    public async Task Me_Without_Session_Is_Unauthorized()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await _factory.CreateClient().GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Duplicate_Email_Is_409()
    {
        var client = _factory.CreateClient();
        var email = Email();
        await client.PostAsJsonAsync("/api/auth/register", Body(email));
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/auth/register", Body(email))).StatusCode);
    }

    [Fact]
    public async Task Wrong_Password_Is_401()
    {
        var client = _factory.CreateClient();
        var email = Email();
        await client.PostAsJsonAsync("/api/auth/register", Body(email));
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await client.PostAsJsonAsync("/api/auth/login", new { email, password = "WrongPass1" })).StatusCode);
    }

    [Fact]
    public async Task Mutation_Without_Csrf_Is_403()
    {
        var client = _factory.CreateClient();
        await client.PostAsJsonAsync("/api/auth/register", Body(Email()));
        Assert.Equal(HttpStatusCode.Forbidden,
            (await client.PatchAsJsonAsync("/api/users/me", new { fullName = "Nour A." })).StatusCode);
    }

    [Fact]
    public async Task Profile_Update_With_Csrf_Succeeds()
    {
        var client = _factory.CreateClient();
        await client.PostAsJsonAsync("/api/auth/register", Body(Email()));
        var request = new HttpRequestMessage(HttpMethod.Patch, "/api/users/me")
        {
            Content = JsonContent.Create(new { fullName = "Nour A. Updated" })
        };
        request.Headers.Add("X-CSRF-Token", await Csrf(client));
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(request)).StatusCode);

        var me = await (await client.GetAsync("/api/auth/me")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Nour A. Updated", me.GetProperty("user").GetProperty("fullName").GetString());
    }

    [Fact]
    public async Task Logout_Revokes_The_Session()
    {
        var client = _factory.CreateClient();
        await client.PostAsJsonAsync("/api/auth/register", Body(Email()));
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/logout");
        request.Headers.Add("X-CSRF-Token", await Csrf(client));
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(request)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Registration_Without_Terms_Is_400()
    {
        Assert.Equal(HttpStatusCode.BadRequest,
            (await _factory.CreateClient().PostAsJsonAsync("/api/auth/register", Body(Email(), terms: false))).StatusCode);
    }

    [Fact]
    public async Task Locations_Return_Seeded_Data()
    {
        var client = _factory.CreateClient();
        var govs = await client.GetFromJsonAsync<JsonElement>("/api/locations/governorates");
        Assert.True(govs.GetProperty("items").GetArrayLength() >= 27);
        var districts = await client.GetFromJsonAsync<JsonElement>("/api/locations/governorates/1/districts");
        Assert.True(districts.GetProperty("items").GetArrayLength() > 0);
    }
}

public sealed class ApiFactory : WebApplicationFactory<Program>
{
    /// <summary>The database the suite runs against; also used by <see cref="MarkEmailVerifiedAsync"/>.</summary>
    public const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Postgres", ConnectionString);
        // The suite registers dozens of users from one IP; the production limit of 10/min would
        // throttle the tests themselves. The limiter itself is still exercised by the auth suite.
        builder.UseSetting("RateLimiting:AuthPermitLimit", "1000");
    }

    /// <summary>
    /// Puts an account in the state the verification link leaves behind, without waiting on mail.
    /// Posting a listing, messaging a seller and proposing an exchange need a confirmed address, so
    /// every helper that registers a user and then acts as one calls this first. The session handler
    /// re-reads the account row on each request, so the next call from the same client is verified.
    /// </summary>
    public static async Task MarkEmailVerifiedAsync(string email)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            "update auth.users set email_verified_at = coalesce(email_verified_at, now()) where email = @email",
            connection);
        command.Parameters.AddWithValue("email", email);
        await command.ExecuteNonQueryAsync();
    }
}
