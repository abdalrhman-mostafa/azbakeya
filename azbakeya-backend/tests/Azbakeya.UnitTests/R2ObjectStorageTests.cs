using Azbakeya.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The rule the integration suite can no longer see: a server with no bucket configured reports
/// itself unconfigured, which is what turns the photo routes into a 503 instead of a lost photo.
/// Development is the one place that is not true, because Program.cs swaps in LocalObjectStorage.
/// </summary>
public sealed class S3ObjectStorageTests
{
    [Fact]
    public void It_Reports_Unconfigured_With_No_Settings()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>())
            .Build();

        using var storage = new S3ObjectStorage(configuration);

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

        using var storage = new S3ObjectStorage(configuration);

        Assert.False(storage.IsConfigured);
    }

    [Fact]
    public void An_Upload_Url_Stays_On_This_Site_So_The_Policy_Allows_It()
    {
        // The browser used to be handed a presigned URL on the bucket's own host. The site's policy
        // is connect-src 'self', so the browser refused the PUT before it left the page: every seller
        // published a listing with no photo and no error but a line of small print. The URL has to be
        // a path on this origin, and it has to carry the one-time token that authorises the write.
        using var storage = new S3ObjectStorage(Configured());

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
        using var storage = new S3ObjectStorage(Configured());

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
        using var storage = new S3ObjectStorage(Configured());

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
        using var storage = new S3ObjectStorage(Configured());

        Assert.Equal("/api/uploads/listings/abc/def.jpg", storage.PublicUrl("listings/abc/def.jpg"));
    }

    [Fact]
    public void A_Public_Url_Ignores_A_Bucket_Base_Url()
    {
        // A bucket host in Storage:PublicBaseUrl used to be handed to the browser, and a private
        // bucket answers 403 to every one of those. Photos are read through this API now, whatever
        // the environment still says.
        using var storage = new S3ObjectStorage(Configured(publicBaseUrl: "https://azbakeya-photos.s3.eu-north-1.amazonaws.com/"));

        Assert.Equal("/api/uploads/listings/abc/def.jpg", storage.PublicUrl("listings/abc/def.jpg"));
    }

    [Fact]
    public void A_Cover_Url_Written_Against_The_Old_Bucket_Host_Still_Resolves_To_Its_Key()
    {
        // Rows written before this change carry the bucket's own URL. Reading one back has to find
        // the object, or an edit would treat a stored photo as somebody else's link.
        using var storage = new S3ObjectStorage(Configured(publicBaseUrl: "https://azbakeya-photos.s3.eu-north-1.amazonaws.com"));

        Assert.Equal("listings/abc/def.jpg", storage.ObjectKeyFromUrl(
            "https://azbakeya-photos.s3.eu-north-1.amazonaws.com/listings/abc/def.jpg"));
        Assert.Equal("listings/abc/def.jpg", storage.ObjectKeyFromUrl("/api/uploads/listings/abc/def.jpg"));
        Assert.Null(storage.ObjectKeyFromUrl("https://covers.openlibrary.org/b/id/12649317-M.jpg"));
    }

    [Fact]
    public void A_Presigned_Upload_With_No_Size_Is_Refused()
    {
        using var storage = new S3ObjectStorage(Configured());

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
