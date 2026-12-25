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
    public async Task A_Card_Size_Render_Is_The_Width_The_Card_Draws_And_Smaller_Than_The_Master()
    {
        var master = await PhotoMaster.TryBuildAsync(Jpeg(2400, 1600), CancellationToken.None);
        Assert.NotNull(master);

        var card = await PhotoMaster.RenderAsync("listings/x/y.webp", 200, master, CancellationToken.None);

        Assert.NotNull(card);
        using var decoded = SKBitmap.Decode(card);
        Assert.Equal(200, decoded.Width);
        Assert.Equal(133, decoded.Height);
        Assert.True(card.Length < master.Length,
            $"the card render is {card.Length} bytes against a master of {master.Length}");
        // The same bytes on the next ask: a card is asked for on every visit.
        Assert.Same(card, await PhotoMaster.RenderAsync("listings/x/y.webp", 200, master, CancellationToken.None));
    }

    [Fact]
    public async Task A_Width_The_Site_Does_Not_Draw_Is_Refused()
    {
        var master = await PhotoMaster.TryBuildAsync(Jpeg(800, 1200), CancellationToken.None);
        Assert.NotNull(master);

        Assert.Null(await PhotoMaster.RenderAsync("listings/x/z.webp", 333, master, CancellationToken.None));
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

    [Fact]
    public async Task A_Portrait_Phone_Photo_Is_Not_Served_On_Its_Side()
    {
        // The way a phone actually writes it: the pixels are landscape, and the Exif block says the
        // phone was held upright, so the picture is portrait once the tag is applied. The metadata
        // strip drops that block, so the rotation has to be baked in here or the cover lies down.
        var source = WithOrientation(Jpeg(1600, 900), orientation: 6);

        var master = await PhotoMaster.TryBuildAsync(source, CancellationToken.None);

        Assert.NotNull(master);
        using var decoded = SKBitmap.Decode(master);
        Assert.True(decoded.Height > decoded.Width,
            $"expected a portrait cover, got {decoded.Width}x{decoded.Height}");
        // 900x1600 once turned upright, scaled to the served width.
        Assert.Equal(PhotoMaster.Width, decoded.Width);
        Assert.Equal(1422, decoded.Height);
    }

    [Fact]
    public async Task An_Upside_Down_Photo_Is_Turned_Back()
    {
        // Orientation 3 is a half turn. A red block in the top-left corner of the file has to end up
        // in the bottom-right of the copy.
        var source = WithOrientation(JpegWithCorner(1200, 800), orientation: 3);

        var master = await PhotoMaster.TryBuildAsync(source, CancellationToken.None);

        Assert.NotNull(master);
        using var decoded = SKBitmap.Decode(master);
        var corner = decoded.GetPixel(decoded.Width - 8, decoded.Height - 8);
        Assert.True(corner.Red > 150 && corner.Green < 100,
            $"expected red in the bottom-right, got {corner.Red},{corner.Green},{corner.Blue}");
    }

    /// <summary>
    /// A JPEG with an Exif orientation tag, written by hand: one APP1 segment carrying a TIFF header
    /// and a single IFD entry for tag 0x0112.
    /// </summary>
    private static byte[] WithOrientation(byte[] jpeg, ushort orientation)
    {
        var exif = new List<byte> { (byte)'E', (byte)'x', (byte)'i', (byte)'f', 0, 0 };
        // Little-endian TIFF header, first IFD at offset 8.
        exif.AddRange(new byte[] { 0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00 });
        // One entry.
        exif.AddRange(new byte[] { 0x01, 0x00 });
        // Tag 0x0112, type SHORT, count 1, value = orientation, padded to four bytes.
        exif.AddRange(new byte[] { 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00 });
        exif.AddRange(new byte[] { (byte)orientation, 0x00, 0x00, 0x00 });
        // No next IFD.
        exif.AddRange(new byte[] { 0x00, 0x00, 0x00, 0x00 });

        var length = exif.Count + 2;
        var output = new List<byte> { 0xFF, 0xD8, 0xFF, 0xE1, (byte)(length >> 8), (byte)(length & 0xFF) };
        output.AddRange(exif);
        output.AddRange(jpeg.AsSpan(2).ToArray());
        return output.ToArray();
    }

    /// <summary>A JPEG with a red block in its top-left corner.</summary>
    private static byte[] JpegWithCorner(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.Beige);
            using var paint = new SKPaint { Color = SKColors.Red };
            canvas.DrawRect(0, 0, width / 3f, height / 3f, paint);
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var encoded = image.Encode(SKEncodedImageFormat.Jpeg, 95);
        return encoded.ToArray();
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
