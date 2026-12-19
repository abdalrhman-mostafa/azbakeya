using Azbakeya.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The Development stand-in for R2. What matters is that it behaves like the real one where the API
/// depends on it: the confirm route reads a size and a content type from storage, the gallery reads
/// a URL, and the cleanup job lists keys. The token is the only thing standing between a stranger and
/// a write, so it is tested both ways.
/// </summary>
public sealed class LocalObjectStorageTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "azbakeya-storage-" + Guid.NewGuid().ToString("N"));

    private LocalObjectStorage Storage(long maxBytes = 5 * 1024 * 1024)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:LocalRoot"] = _root,
                ["Storage:MaxUploadBytes"] = maxBytes.ToString()
            })
            .Build();
        return new LocalObjectStorage(configuration);
    }

    [Fact]
    public void It_Is_Configured_With_No_Settings_At_All()
    {
        Assert.True(Storage().IsConfigured);
    }

    [Fact]
    public void A_Presigned_Url_Carries_The_Key_And_A_Token()
    {
        var storage = Storage();
        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 2048, TimeSpan.FromMinutes(5));

        Assert.Equal("listings/abc/def.jpg", upload.ObjectKey);
        Assert.StartsWith(LocalObjectStorage.UploadPath + "/listings/abc/def.jpg?token=", upload.Url);
        Assert.True(upload.ExpiresAt > DateTimeOffset.UtcNow);
        Assert.Equal("/api/dev/uploads/listings/abc/def.jpg", storage.PublicUrl(upload.ObjectKey));
    }

    [Fact]
    public void Only_The_Issued_Token_Authorises_The_Key()
    {
        var storage = Storage();
        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/png", 4096, TimeSpan.FromMinutes(5));
        var token = upload.Url.Split("token=", StringSplitOptions.RemoveEmptyEntries)[1];

        Assert.True(storage.TryAuthorize("listings/abc/def.jpg", token, out var contentType));
        Assert.Equal("image/png", contentType);

        Assert.False(storage.TryAuthorize("listings/abc/def.jpg", "not-the-token", out _));
        Assert.False(storage.TryAuthorize("listings/abc/def.jpg", null, out _));
        Assert.False(storage.TryAuthorize("listings/other/def.jpg", token, out _));
    }

    [Fact]
    public void The_Issued_Url_Carries_The_Size_It_Is_For()
    {
        // The local stand-in for R2 has to hold the PUT to the same ceiling the signed URL does,
        // otherwise the tests that pass here would not mean anything about the real bucket.
        var storage = Storage();
        var upload = storage.CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 1234, TimeSpan.FromMinutes(5));
        var token = upload.Url.Split("token=", StringSplitOptions.RemoveEmptyEntries)[1];

        Assert.True(storage.TryAuthorize("listings/abc/def.jpg", token, out _, out var sizeBytes));
        Assert.Equal(1234, sizeBytes);
    }

    [Fact]
    public void An_Upload_With_No_Size_Is_Refused()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            Storage().CreateUploadUrl("listings/abc/def.jpg", "image/jpeg", 0, TimeSpan.FromMinutes(5)));
    }

    [Fact]
    public async Task A_Stored_File_Reports_Its_Size_And_Type_And_Can_Be_Deleted()
    {
        var storage = Storage();
        var path = storage.PathFor("listings/abc/def.png")!;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await File.WriteAllBytesAsync(path, new byte[1234]);

        var stored = await storage.StatAsync("listings/abc/def.png", CancellationToken.None);
        Assert.NotNull(stored);
        Assert.Equal(1234, stored!.SizeBytes);
        Assert.Equal("image/png", stored.ContentType);

        var listed = await storage.ListAsync("listings/", CancellationToken.None);
        Assert.Contains(listed, item => item.Key == "listings/abc/def.png");

        await storage.DeleteAsync("listings/abc/def.png", CancellationToken.None);
        Assert.Null(await storage.StatAsync("listings/abc/def.png", CancellationToken.None));
    }

    [Theory]
    [InlineData("../secrets.txt")]
    [InlineData("listings/../../etc/passwd")]
    [InlineData("/etc/passwd")]
    [InlineData("listings/a b.jpg")]
    [InlineData("")]
    public void A_Key_That_Could_Escape_The_Root_Is_Refused(string key)
    {
        Assert.Null(Storage().PathFor(key));
    }

    [Fact]
    public void The_Content_Type_Comes_From_The_Extension()
    {
        Assert.Equal("image/jpeg", LocalObjectStorage.ContentTypeFor("a/b.jpg"));
        Assert.Equal("image/webp", LocalObjectStorage.ContentTypeFor("a/b.webp"));
        Assert.Null(LocalObjectStorage.ContentTypeFor("a/b.html"));
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
