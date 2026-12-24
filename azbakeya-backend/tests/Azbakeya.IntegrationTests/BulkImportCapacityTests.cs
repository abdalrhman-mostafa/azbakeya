using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The cap proof on the import path, on a seeded database.
///
/// There is no listing ceiling any more: the form path is covered by
/// TrustAndSafetyTests.A_Store_Lists_Past_The_Old_Ceiling, and this is the other half, the one a
/// seller meets through the sheet and photo importers. A batch bigger than the ceiling the site
/// used to have goes through whole, the report says there is no ceiling to hit, and the number the
/// page prints beside the rows is the count of what the account already has rather than a limit.
/// </summary>
public class BulkImportCapacityTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public BulkImportCapacityTests(ApiFactory factory) => _factory = factory;

    /// <summary>The ceiling the site used to have: the "50 books" plan.</summary>
    private const int OldCeiling = 50;

    private static async Task<HttpClient> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"bulk-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Bulk Import Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        // Posting a listing needs a confirmed address; this is the state the link leaves behind.
        await ApiFactory.MarkEmailVerifiedAsync(email);
        return client;
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, string path, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-Token", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    /// <summary>Rows shaped the way the browser sends them: the CSV's own column names as fields.</summary>
    private static object[] Sheet(int count) =>
        Enumerable.Range(1, count).Select(i => (object)new
        {
            line = i,
            title = $"كتاب الدفعة {i}",
            author = "كاتب الدفعة",
            publisher = "دار الدفعة",
            condition = "Good",
            price = "120",
            genre = "Fiction",
            isbn = "",
            copies = "1",
            pageCount = "",
            coverUrl = "",
            governorate = "القاهرة",
            district = "مدينة نصر",
            language = "ar",
            branch = ""
        }).ToArray();

    [Fact]
    public async Task A_Sheet_Bigger_Than_The_Old_Ceiling_Is_Not_Refused()
    {
        var client = await SignedInAsync(_factory);
        var rows = Sheet(OldCeiling + 1);

        var preview = await SendAsync(client, "/api/listings/bulk/preview", new { rows });
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        // The preview answers with the report itself; only the commit wraps it in a jobId.
        var report = await preview.Content.ReadFromJsonAsync<JsonElement>();

        // Nothing to hit: the cap is null, the batch is not over anything, and the count beside the
        // rows is what the account already has.
        Assert.Equal(JsonValueKind.Null, report.GetProperty("capacity").GetProperty("cap").ValueKind);
        Assert.False(report.GetProperty("capacity").GetProperty("exceeded").GetBoolean());
        Assert.Equal(0, report.GetProperty("capacity").GetProperty("used").GetInt32());
        Assert.Equal(OldCeiling + 1, report.GetProperty("capacity").GetProperty("requested").GetInt32());

        // Every row is valid, so the sheet is one row over the old ceiling and still whole.
        var valid = report.GetProperty("valid").GetInt32();
        Assert.True(valid == OldCeiling + 1,
            $"expected {OldCeiling + 1} valid rows, got {valid}: {report.GetProperty("rows")}");

        var commit = await SendAsync(client, "/api/listings/bulk/commit", new { rows });
        Assert.Equal(HttpStatusCode.OK, commit.StatusCode);
        var committed = await commit.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(OldCeiling + 1, committed.GetProperty("created").GetInt32());
    }
}
