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
    public void An_Upload_Url_Stays_On_This_Site_So_The_Policy_Allows_It()
    {
        // The browser used to be handed a presigned URL on the bucket's own host. The site's policy
        // is connect-src 'self', so the browser refused the PUT before it left the page: every seller
        // published a listing with no photo and no error but a line of small print. The URL has to be
        // a path on this origin, and it has to carry the one-time token that authorises the write.
        using var storage = new R2ObjectStorage(Configured());

        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 1234, TimeSpan.FromMinutes(5));

        Assert.StartsWith("/api/uploads/listings/abc/def.jpg?token=", upload.Url);
        Assert.DoesNotContain("://", upload.Url);
        Assert.Equal("listings/abc/def.jpg", upload.ObjectKey);
    }

    [Fact]
    public void The_Upload_Url_Is_Authorised_By_Its_One_Time_Token()
    {
        // What the presigned signature used to enforce: the write is allowed for this key, at the
        // content type the API approved, and for no more bytes than the API approved.
        using var storage = new R2ObjectStorage(Configured());

        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/png", 4096, TimeSpan.FromMinutes(5));
        var token = upload.Url[(upload.Url.IndexOf("token=", StringComparison.Ordinal) + 6)..];

        Assert.True(storage.TryAuthorizeUpload("listings/abc/def.jpg", token, out var contentType, out var sizeBytes));
        Assert.Equal("image/png", contentType);
        Assert.Equal(4096, sizeBytes);

        // Another key, another token, no token at all: all refused.
        Assert.False(storage.TryAuthorizeUpload("listings/abc/other.jpg", token, out _, out _));
        Assert.False(storage.TryAuthorizeUpload("listings/abc/def.jpg", "not-the-token", out _, out _));
        Assert.False(storage.TryAuthorizeUpload("listings/abc/def.jpg", null, out _, out _));
    }

    [Fact]
    public void An_Expired_Upload_Url_Is_Refused()
    {
        using var storage = new R2ObjectStorage(Configured());

        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 1234, TimeSpan.FromMilliseconds(1));
        var token = upload.Url[(upload.Url.IndexOf("token=", StringComparison.Ordinal) + 6)..];
        Thread.Sleep(20);

        Assert.False(storage.TryAuthorizeUpload("listings/abc/def.jpg", token, out _, out _));
    }

    [Fact]
    public void A_Public_Url_Without_A_Base_Url_Is_A_Path_Not_A_Bare_Key()
    {
        // Storage:PublicBaseUrl is optional. With it unset the old code returned the object key on its
        // own, which no browser can resolve, so a stored photo rendered as a broken image.
        using var storage = new R2ObjectStorage(Configured());

        Assert.Equal("/api/uploads/listings/abc/def.jpg", storage.PublicUrl("listings/abc/def.jpg"));
    }

    [Fact]
    public void A_Public_Url_Uses_The_Base_Url_When_One_Is_Configured()
    {
        using var storage = new R2ObjectStorage(Configured(publicBaseUrl: "https://photos.azbakeya.com/"));

        Assert.Equal("https://photos.azbakeya.com/listings/abc/def.jpg", storage.PublicUrl("listings/abc/def.jpg"));
    }

    [Fact]
    public void A_Presigned_Upload_With_No_Size_Is_Refused()
    {
        using var storage = new R2ObjectStorage(Configured());

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 0, TimeSpan.FromMinutes(5)));
    }

    private static IConfiguration Configured(string? publicBaseUrl = null) =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:PublicBaseUrl"] = publicBaseUrl,
                ["Storage:Endpoint"] = "https://example.r2.cloudflarestorage.com",
                ["Storage:Bucket"] = "azbakeya-photos",
                ["Storage:AccessKey"] = "key",
                ["Storage:SecretKey"] = "secret",
                ["Storage:Region"] = "auto"
            })
            .Build();
}
