using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// A listing is born a draft: the create endpoint refuses to take a status from the client, so
/// going live is always its own call. Tests that need a listing on Browse publish it exactly the
/// way the site does, through the status transition the API re-checks.
/// </summary>
internal static class ListingPublish
{
    public static async Task PublishAsync(HttpClient client, Guid id)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/listings/{id}/status")
        {
            Content = JsonContent.Create(new { status = "ACTIVE" })
        };
        request.Headers.Add("X-CSRF-Token", await Csrf.TokenAsync(client));
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}

internal static class Csrf
{
    public static async Task<string> TokenAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }
}
