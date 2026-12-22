using Azbakeya.Infrastructure.Storage;
using SkiaSharp;

namespace Azbakeya.UnitTests;

public sealed class PhotoMasterTests
{
    [Fact]
    public async Task A_Phone_Sized_Photo_Comes_Back_At_The_Width_The_Page_Renders()
    {
        // 3000x2000 is what a phone camera produces, and the file a seller uploads today.
        var source = Jpeg(3000, 2000);

        var master = await PhotoMaster.TryBuildAsync(source, CancellationToken.None);

        Assert.NotNull(master);
        using var decoded = SKBitmap.Decode(master);
        Assert.Equal(PhotoMaster.Width, decoded.Width);
        // The shape of the picture is kept: 3000x2000 is 3:2, so 800 wide is 533 tall.
        Assert.Equal(533, decoded.Height);
    }

    [Fact]
    public async Task The_Copy_Is_A_Webp_And_Much_Smaller_Than_The_Original()
    {
        var source = Jpeg(2400, 1600);

        var master = await PhotoMaster.TryBuildAsync(source, CancellationToken.None);

        Assert.NotNull(master);
        Assert.True(master.Length < source.Length / 4,
            $"the copy is {master.Length} bytes against an original of {source.Length}");
        // RIFF....WEBP: the bytes the browser is told are an image/webp.
        Assert.Equal("RIFF", System.Text.Encoding.ASCII.GetString(master, 0, 4));
        Assert.Equal("WEBP", System.Text.Encoding.ASCII.GetString(master, 8, 4));
    }

    [Fact]
    public async Task A_Small_Photo_Is_Never_Enlarged()
    {
        var source = Jpeg(320, 480);

        var master = await PhotoMaster.TryBuildAsync(source, CancellationToken.None);

        // Either the re-encode is smaller and kept, or it is not and the original is served.
        if (master is not null)
        {
            using var decoded = SKBitmap.Decode(master);
            Assert.Equal(320, decoded.Width);
            Assert.Equal(480, decoded.Height);
        }
    }

    [Fact]
    public async Task Something_That_Is_Not_An_Image_Is_Left_Alone()
    {
        var notAnImage = System.Text.Encoding.UTF8.GetBytes("this is a text file pretending to be a jpeg");

        Assert.Null(await PhotoMaster.TryBuildAsync(notAnImage, CancellationToken.None));
    }

    [Fact]
    public void The_Served_Copy_Sits_Beside_The_Original_With_A_Webp_Extension()
    {
        Assert.Equal("listings/abc/def.webp", PhotoMaster.KeyFor("listings/abc/def.jpg"));
        Assert.Equal("listings/abc/def.webp", PhotoMaster.KeyFor("listings/abc/def.png"));
        // Already a WebP: the key is the same key, which is what tells the caller to look for no copy.
        Assert.Equal("listings/abc/def.webp", PhotoMaster.KeyFor("listings/abc/def.webp"));
    }

    /// <summary>A JPEG of that size, built here so the test carries no binary fixture.</summary>
    private static byte[] Jpeg(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            // Something with detail in it, so the encoder has real work and the size comparison means
            // anything at all.
            canvas.Clear(SKColors.Beige);
            using var paint = new SKPaint { Color = SKColors.SaddleBrown, IsAntialias = false };
            for (var x = 0; x < width; x += 7)
                canvas.DrawRect(x, 0, 3, height, paint);
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var encoded = image.Encode(SKEncodedImageFormat.Jpeg, 92);
        return encoded.ToArray();
    }
}
