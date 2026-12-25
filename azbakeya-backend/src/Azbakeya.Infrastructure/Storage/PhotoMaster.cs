using SkiaSharp;

namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// The copy of a photo that the site actually serves.
///
/// A seller photographs a book with a phone and the file is one to five megabytes. A catalogue page
/// shows a dozen covers, so twelve of those is an eighteen megabyte page, which on a mobile
/// connection in Egypt is a page nobody waits for. The site needs about a hundred kilobytes a
/// cover, so the API re-encodes every upload once, at the size the largest render asks for, and
/// serves that.
///
/// The original is kept in the bucket next to it: nothing is destroyed by an upload, and a later
/// change of size can be re-made from the original instead of asking the seller to photograph the
/// book again.
///
/// The work happens inside the request that receives the bytes, because the API already holds the
/// whole file in memory to strip its metadata. Resizing needs a decoder, which is why this is the
/// one place in the backend with an image library.
/// </summary>
public static class PhotoMaster
{
    /// <summary>The width the detail page renders at, so nothing larger is ever downloaded.</summary>
    public const int Width = 800;

    /// <summary>WebP at 80 is visually indistinguishable from the original at a tenth of the bytes.</summary>
    public const int Quality = 80;

    /// <summary>
    /// The most pixels a photo may declare: 40 megapixels, above every phone camera that photographs
    /// books and far below what would hurt the host. The size comes out of the file, and a 5 MiB file
    /// can declare 20000x20000 — a 1.6 GB bitmap at the moment of allocation, before any resize.
    /// A file that declares more is served as it arrived, like one the decoder cannot read.
    /// </summary>
    private const long MaxPixels = 40_000_000;

    public const string ContentType = "image/webp";
    public const string Extension = ".webp";

    /// <summary>
    /// Three at a time. A twelve megapixel photo decodes to about forty-eight megabytes of pixels,
    /// so the constraint on that instance is memory rather than processor, and a burst of sellers
    /// uploading at once must queue rather than exhaust it.
    /// </summary>
    private static readonly SemaphoreSlim Gate = new(3, 3);

    /// <summary>
    /// Where the served copy of an upload lives. Same folder, same name, a WebP extension: the
    /// object the seller uploaded and the object the site serves stay next to each other, and the
    /// key never changes once written.
    /// </summary>
    public static string KeyFor(string objectKey) =>
        Path.ChangeExtension(objectKey, Extension);

    /// <summary>
    /// The re-encoded bytes, or null when the image cannot be decoded or would not get smaller.
    /// A null answer is not an error: the caller stores the original and serves that, which is what
    /// happened before this existed.
    /// </summary>
    public static async Task<byte[]?> TryBuildAsync(byte[] source, CancellationToken ct)
    {
        if (source.Length == 0) return null;

        await Gate.WaitAsync(ct);
        try
        {
            return Build(source);
        }
        catch (Exception)
        {
            // A file the decoder refuses is not an error the seller has to see: the original is
            // stored and served exactly as it arrived, which is what the site did before this
            // existed. An upload must never fail because the re-encode could not be made.
            return null;
        }
        finally
        {
            Gate.Release();
        }
    }

    private static byte[]? Build(byte[] source)
    {
        // A phone writes the picture the way its sensor reads it and records in the Exif block which
        // way up the phone was held. The metadata strip drops that block for privacy, and the tag
        // goes with it, so the orientation has to be applied to the pixels before it is lost: a
        // portrait photograph of a book would otherwise lie on its side, and a photo of a book on a
        // phone is usually portrait.
        using var codec = SKCodec.Create(new SKMemoryStream(source));
        if (codec is null || codec.Info.Width <= 0 || codec.Info.Height <= 0) return null;

        // The dimensions come out of the file, and a file is only bounded by the upload cap: a 5 MiB
        // PNG can declare 20000x20000, which is a 1.6 GB bitmap the moment it is allocated, before
        // any resize. Three of those under the semaphore is a dead API on a host with no memory
        // limit. A photograph of a book has no business being larger than this, so the declared size
        // is refused before anything is allocated rather than after the host has fallen over.
        if ((long)codec.Info.Width * codec.Info.Height > MaxPixels) return null;

        using var decoded = new SKBitmap(codec.Info);
        var read = codec.GetPixels(decoded.Info, decoded.GetPixels());
        if (read is not (SKCodecResult.Success or SKCodecResult.IncompleteInput)) return null;

        using var original = Upright(decoded, codec.EncodedOrigin);
        if (original is null || original.Width <= 0 || original.Height <= 0) return null;

        // Never enlarge: a cover already smaller than the target is left at its own size, and only
        // the re-encode is kept, because that is where most of a heavy file's bytes are.
        var width = Math.Min(Width, original.Width);
        var height = (int)Math.Round(original.Height * (width / (double)original.Width));
        if (height <= 0) return null;

        using var resized = width == original.Width && height == original.Height
            ? original.Copy()
            : original.Resize(
                new SKImageInfo(width, height, original.ColorType, original.AlphaType),
                new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        if (resized is null) return null;

        using var image = SKImage.FromBitmap(resized);
        using var encoded = image.Encode(SKEncodedImageFormat.Webp, Quality);
        if (encoded is null) return null;

        var bytes = encoded.ToArray();

        // A small original that re-encodes larger is served as it is: the point is fewer bytes.
        return bytes.Length < source.Length ? bytes : null;
    }

    /// <summary>
    /// The pixels turned the way the camera was held. Eight cases: four rotations and the four
    /// mirrored ones, which phones use for the front camera.
    /// </summary>
    private static SKBitmap Upright(SKBitmap source, SKEncodedOrigin origin)
    {
        if (origin == SKEncodedOrigin.TopLeft) return source.Copy();

        var swaps = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop
                           or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        var width = swaps ? source.Height : source.Width;
        var height = swaps ? source.Width : source.Height;

        var upright = new SKBitmap(width, height);
        using var canvas = new SKCanvas(upright);
        switch (origin)
        {
            case SKEncodedOrigin.TopRight:
                canvas.Translate(width, 0);
                canvas.Scale(-1, 1);
                break;
            case SKEncodedOrigin.BottomRight:
                canvas.Translate(width, height);
                canvas.RotateDegrees(180);
                break;
            case SKEncodedOrigin.BottomLeft:
                canvas.Translate(0, height);
                canvas.Scale(1, -1);
                break;
            case SKEncodedOrigin.LeftTop:
                canvas.RotateDegrees(90);
                canvas.Scale(-1, 1);
                break;
            case SKEncodedOrigin.RightTop:
                canvas.Translate(width, 0);
                canvas.RotateDegrees(90);
                break;
            case SKEncodedOrigin.RightBottom:
                canvas.Translate(width, 0);
                canvas.RotateDegrees(90);
                canvas.Scale(1, -1);
                break;
            case SKEncodedOrigin.LeftBottom:
                canvas.Translate(0, height);
                canvas.RotateDegrees(270);
                break;
        }

        canvas.DrawBitmap(source, 0, 0);
        return upright;
    }
}
