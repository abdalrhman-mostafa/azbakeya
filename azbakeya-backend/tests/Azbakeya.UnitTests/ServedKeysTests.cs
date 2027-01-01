using Azbakeya.Infrastructure.Storage;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The anonymous photo route serves one prefix and nothing else. The bucket it reads from also
/// holds the nightly database dump, so "any key in the bucket" was the whole database served to
/// anyone who could name the file.
/// </summary>
public sealed class ServedKeysTests
{
    [Theory]
    [InlineData("listings/01a2c24180cd78239889/9f2b.jpg")]
    [InlineData("listings/01a2c24180cd78239889/9f2b.webp")]
    [InlineData("/listings/01a2c24180cd78239889/9f2b.jpg")]
    public void A_photo_key_is_served(string key) => Assert.True(ServedKeys.IsPhoto(key));

    [Theory]
    [InlineData("backups/db/2026/12/31/azbakeya-20261231T000000Z.dump")]
    [InlineData("backups/photos/2026/12/31/azbakeya-photos.tar.gz")]
    [InlineData("listings/../backups/db/x.dump")]
    [InlineData("listings")]
    [InlineData("listings/")]
    [InlineData("listings/01a2c24180cd78239889/")]
    [InlineData("Listings/01a2c24180cd78239889/9f2b.jpg")]
    [InlineData("listings\\..\\backups\\x.dump")]
    [InlineData("")]
    [InlineData(null)]
    public void Anything_else_is_refused(string? key) => Assert.False(ServedKeys.IsPhoto(key));
}
