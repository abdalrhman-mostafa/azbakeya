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

    [Fact]
    public void A_Presigned_Upload_Signs_The_Size_So_The_Bucket_Enforces_It()
    {
        // The ceiling is only real if the number travels in the signature: the bucket refuses a
        // request whose signed headers do not match, so a client that ignores the size the API
        // approved gets a 403 from R2 instead of a stored object.
        using var storage = new R2ObjectStorage(Configured());
        Assert.True(storage.IsConfigured);

        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 1234, TimeSpan.FromMinutes(5));

        var query = upload.Url[(upload.Url.IndexOf('?') + 1)..]
            .Split('&')
            .Select(pair => pair.Split('=', 2))
            .ToDictionary(pair => pair[0], pair => Uri.UnescapeDataString(pair.Length > 1 ? pair[1] : string.Empty));

        Assert.True(query.ContainsKey("X-Amz-SignedHeaders"), upload.Url);
        var signed = query["X-Amz-SignedHeaders"].Split(';');
        Assert.Contains("content-length", signed);
        Assert.Contains("content-type", signed);
        Assert.Contains("host", signed);
        Assert.StartsWith("https://example.r2.cloudflarestorage.com/azbakeya-photos/listings/abc/def.jpg", upload.Url);
    }

    [Fact]
    public void An_Aws_S3_Endpoint_Signs_With_The_Configured_Region()
    {
        // The client forces path-style addressing, which AWS S3 serves as
        // https://s3.<region>.amazonaws.com/<bucket>/<key>. What decides whether the signature is
        // accepted is the region inside X-Amz-Credential: it must be the bucket's own region, not
        // the "auto" that R2 wants.
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:Endpoint"] = "https://s3.me-south-1.amazonaws.com",
                ["Storage:Bucket"] = "azbakeya-photos",
                ["Storage:AccessKey"] = "key",
                ["Storage:SecretKey"] = "secret",
                ["Storage:Region"] = "me-south-1"
            })
            .Build();

        using var storage = new R2ObjectStorage(configuration);
        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 1234, TimeSpan.FromMinutes(5));

        var query = upload.Url[(upload.Url.IndexOf('?') + 1)..]
            .Split('&')
            .Select(pair => pair.Split('=', 2))
            .ToDictionary(pair => pair[0], pair => Uri.UnescapeDataString(pair.Length > 1 ? pair[1] : string.Empty));
        Assert.Contains("/me-south-1/s3/aws4_request", query["X-Amz-Credential"]);
        Assert.StartsWith("https://s3.me-south-1.amazonaws.com/azbakeya-photos/listings/abc/def.jpg", upload.Url);
    }

    [Fact]
    public void A_Presigned_Upload_With_No_Size_Is_Refused()
    {
        using var storage = new R2ObjectStorage(Configured());

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 0, TimeSpan.FromMinutes(5)));
    }

    private static IConfiguration Configured() =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:Endpoint"] = "https://example.r2.cloudflarestorage.com",
                ["Storage:Bucket"] = "azbakeya-photos",
                ["Storage:AccessKey"] = "key",
                ["Storage:SecretKey"] = "secret",
                ["Storage:Region"] = "auto"
            })
            .Build();
}
