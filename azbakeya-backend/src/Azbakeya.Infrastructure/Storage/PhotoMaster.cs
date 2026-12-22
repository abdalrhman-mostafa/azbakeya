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
        using var original = SKBitmap.Decode(source);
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
}
