using Azbakeya.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The rule the integration suite can no longer see: a server with no bucket configured reports
/// itself unconfigured, which is what turns the photo routes into a 503 instead of a lost photo.
/// Development is the one place that is not true, because Program.cs swaps in LocalObjectStorage.
/// </summary>
public sealed class R2ObjectStorageTests
{
    [Fact]
    public void It_Reports_Unconfigured_With_No_Settings()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>())
            .Build();

        using var storage = new R2ObjectStorage(configuration);

        Assert.False(storage.IsConfigured);
    }

    [Fact]
    public void A_Missing_Piece_Leaves_It_Unconfigured()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:Endpoint"] = "https://example.r2.cloudflarestorage.com",
                ["Storage:Bucket"] = "azbakeya-photos",
                ["Storage:AccessKey"] = "key"
                // no secret
            })
            .Build();

        using var storage = new R2ObjectStorage(configuration);

        Assert.False(storage.IsConfigured);
    }
}
