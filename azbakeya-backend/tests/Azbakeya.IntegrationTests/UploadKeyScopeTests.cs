using System.Net;
using System.Text;
using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Storage;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The anonymous read route serves photographs and nothing else.
///
/// The bucket it reads from also holds the nightly database dump, written there by the backup
/// script under backups/. Before this guard the route served any key in the bucket, so anyone who
/// could name the file could download the whole database with no session and no signature. The two
/// keys below are the same route, one object apart: the photo must still serve, and the dump must
/// not - including when the dump's name happens to carry an image extension, which is what makes
/// the refusal the prefix rule rather than the content type.
/// </summary>
public class UploadKeyScopeTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public UploadKeyScopeTests(ApiFactory factory) => _factory = factory;

    [Fact]
    public async Task The_Read_Route_Serves_A_Photo_And_Refuses_The_Backup_Key_Beside_It()
    {
        var client = _factory.CreateClient();
        var storage = _factory.Services.GetRequiredService<IObjectStorage>();
        Assert.IsType<LocalObjectStorage>(storage);

        var stamp = Guid.NewGuid().ToString("N");
        var photoKey = $"listings/{stamp}/{Guid.NewGuid():N}.jpg";
        var dumpKey = $"backups/db/2026/12/31/azbakeya-{stamp}.dump";
        var disguisedKey = $"backups/db/2026/12/31/azbakeya-{stamp}.jpg";

        await PlantAsync(client, storage, photoKey, "a photograph");
        await PlantAsync(client, storage, dumpKey, "the whole database");
        await PlantAsync(client, storage, disguisedKey, "the whole database, wearing an image name");

        var root = LocalObjectStorage.UploadPath;

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"{root}/{photoKey}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"{root}/{dumpKey}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"{root}/{disguisedKey}")).StatusCode);
    }

    /// <summary>Puts an object where the site would have put it, through the same token route.</summary>
    private static async Task PlantAsync(HttpClient client, IObjectStorage storage, string key, string body)
    {
        var bytes = Encoding.UTF8.GetBytes(body);
        var upload = storage.CreateUploadUrl(key, "application/octet-stream", bytes.Length, TimeSpan.FromMinutes(5));
        var put = await client.PutAsync(upload.Url, new ByteArrayContent(bytes));
        Assert.True(put.IsSuccessStatusCode, $"put {key} answered {(int)put.StatusCode}");
    }
}
