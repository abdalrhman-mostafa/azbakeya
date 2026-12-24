using System.Text;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// The photo-to-rows step, in one place: what a photo may be, what a row must survive, and how the
/// model's answer becomes something the review table can show.
///
/// Two rules run through the whole class. The model's output is data, not a listing: every field is
/// trimmed, control characters and bidi marks are stripped, lengths are capped, an ISBN has to pass
/// the same check digit the sheet import uses, and a row without a title is dropped rather than
/// saved as "Unknown". And the photos are gone when the response is written: the bytes live in this
/// call, are base64'd into the provider request, and nothing is stored.
///
/// The vision provider is injected, so the whole pipeline is testable with a fake that returns a
/// fixed candidate list and no network at all.
/// </summary>
public sealed class ShelfScanService
{
    /// <summary>One scan is one shelf. More photos than this belong in a second scan.</summary>
    public const int MaxImages = 5;

    /// <summary>A phone photo is 2-5 MB. Five matches Storage.MaxUploadBytes and bounds worst-case memory.</summary>
    public const int MaxImageBytes = 5 * 1024 * 1024;

    /// <summary>One review table is already a lot of editing. Beyond this, photograph one shelf.</summary>
    public const int MaxCandidates = 40;

    public const int MaxTitleLength = 200;
    public const int MaxAuthorLength = 200;

    private readonly IBookVisionProvider _vision;
    private readonly ILogger<ShelfScanService> _logger;

    public ShelfScanService(IBookVisionProvider vision, ILogger<ShelfScanService> logger)
    {
        _vision = vision;
        _logger = logger;
    }

    public bool IsConfigured => _vision.IsConfigured;

    public string Model => _vision.Model;

    /// <summary>
    /// Checks the images, asks the provider, and returns rows that are safe to review. Throws
    /// <see cref="VisionNotConfiguredException"/> when there is no key, and
    /// <see cref="VisionProviderException"/> when the provider fails, so the endpoint can answer
    /// 503 and 502 instead of a bare 500.
    /// </summary>
    public async Task<ShelfScanResponse> ScanAsync(IReadOnlyList<VisionImage> images, CancellationToken ct)
    {
        if (!_vision.IsConfigured)
            throw new VisionNotConfiguredException(
                "Photo reading is not set up on this server: no vision API key is configured.");

        if (images.Count == 0)
            throw new ArgumentException("Choose at least one photo.", nameof(images));

        if (images.Count > MaxImages)
            throw new ArgumentException($"Up to {MaxImages} photos at a time.", nameof(images));

        foreach (var image in images)
        {
            if (image.Bytes.Length == 0)
                throw new ArgumentException("One of the photos is empty.", nameof(images));

            if (image.Bytes.Length > MaxImageBytes)
                throw new ArgumentException(
                    $"Each photo has to be under {MaxImageBytes / (1024 * 1024)} MB.", nameof(images));

            if (SniffImageType(image.Bytes) is null)
                throw new ArgumentException("That file is not a JPEG, PNG or WebP image.", nameof(images));
        }

        VisionResult result;
        try
        {
            result = await _vision.DetectAsync(images, ct);
        }
        catch (VisionProviderException exception)
        {
            // The count and the reason only. Nothing from the provider body, which can echo the image.
            _logger.LogWarning("Shelf scan failed: {Reason}", exception.Message);
            throw;
        }

        return Normalise(images.Count, result, _vision.Model);
    }

    /// <summary>
    /// The model's answer, cleaned and bounded. Public and static so the tests can drive it with
    /// hand-written answers, including the ones a real model produces when it misbehaves.
    /// </summary>
    public static ShelfScanResponse Normalise(int imageCount, VisionResult result, string model = "")
    {
        var warnings = new List<string>(result.Notes);

        var cleaned = new List<ShelfCandidate>(result.Books.Count);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var withoutTitle = 0;
        var duplicates = 0;
        var badIsbn = 0;
        var truncated = 0;
        var withoutConfidence = 0;

        // Clean once, then cut to the limit, counting the cuts so the seller hears about them.
        string? Limit(string? raw, int max)
        {
            var value = Clean(raw);
            if (value is null) return null;
            if (value.Length <= max) return value;
            truncated++;
            return Truncate(value, max);
        }

        foreach (var book in result.Books)
        {
            var title = Limit(book.Title, MaxTitleLength);
            if (title is null || title.Length < 2)
            {
                withoutTitle++;
                continue;
            }

            var author = Limit(book.Author, MaxAuthorLength);

            string? isbn = null;
            var rawIsbn = Limit(book.Isbn, 40);
            if (rawIsbn is not null)
            {
                // The same check digit the sheet import applies: a wrong ISBN would send the
                // seller, and the cover lookup, to a different book entirely.
                isbn = BulkImportService.ParseIsbn(rawIsbn);
                if (isbn is null) badIsbn++;
            }

            double confidence;
            if (book.Confidence is { } reported)
                confidence = Math.Clamp(double.IsFinite(reported) ? reported : 0.5, 0, 1);
            else
            {
                confidence = 0.5;
                withoutConfidence++;
            }

            // The same shelf photographed twice, or two photos that overlap, reads the same book
            // twice. An ISBN settles it; without one, the title and author do.
            var key = isbn is not null
                ? "isbn:" + isbn
                : "text:" + title.ToLowerInvariant() + "|" + (author ?? "").ToLowerInvariant();
            if (!seen.Add(key))
            {
                duplicates++;
                continue;
            }

            cleaned.Add(new ShelfCandidate(cleaned.Count + 1, title, author, isbn, confidence,
                Limit(book.Note, 200)));
        }

        var overCap = 0;
        if (cleaned.Count > MaxCandidates)
        {
            overCap = cleaned.Count - MaxCandidates;
            cleaned = cleaned.Take(MaxCandidates).ToList();
        }

        if (withoutTitle > 0)
            warnings.Add(withoutTitle == 1
                ? "1 row had no readable title and was left out."
                : $"{withoutTitle} rows had no readable title and were left out.");
        if (badIsbn > 0)
            warnings.Add(badIsbn == 1
                ? "1 ISBN read from the photo did not check out and was cleared. Type it in if you can read it."
                : $"{badIsbn} ISBNs read from the photos did not check out and were cleared. Type them in if you can read them.");
        if (duplicates > 0)
            warnings.Add(duplicates == 1
                ? "1 duplicate was left out."
                : $"{duplicates} duplicates were left out.");
        if (truncated > 0)
            warnings.Add(truncated == 1
                ? "1 field was too long to keep whole and was shortened."
                : $"{truncated} fields were too long to keep whole and were shortened.");
        if (withoutConfidence > 0)
            warnings.Add("Some rows came back without a confidence score; they are marked as uncertain.");
        if (overCap > 0)
            warnings.Add(
                $"A scan returns up to {MaxCandidates} books; {overCap} more were left out. Photograph one shelf at a time.");

        return new ShelfScanResponse(
            imageCount,
            result.Books.Count,
            cleaned.Count,
            cleaned,
            warnings,
            model);
    }

    /// <summary>
    /// What the file actually is, from its first bytes. The browser's Content-Type and the file
    /// name are both attacker-controlled, so neither decides this.
    /// </summary>
    public static string? SniffImageType(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
            return "image/jpeg";

        if (bytes.Length >= 8
            && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
            && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A)
            return "image/png";

        if (bytes.Length >= 12
            && bytes[0] == (byte)'R' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F' && bytes[3] == (byte)'F'
            && bytes[8] == (byte)'W' && bytes[9] == (byte)'E' && bytes[10] == (byte)'B' && bytes[11] == (byte)'P')
            return "image/webp";

        return null;
    }

    /// <summary>
    /// One line of readable text: control characters, zero-width characters and the bidi marks a
    /// model likes to sprinkle into Arabic are dropped, and runs of whitespace become one space.
    /// Nothing is truncated here; <see cref="Truncate"/> does that and the caller counts it.
    /// </summary>
    public static string? Clean(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var builder = new StringBuilder(raw.Length);
        var pendingSpace = false;

        foreach (var character in raw)
        {
            // A control character ends a word rather than joining two: "spine\0hidden" is two
            // words, not "spinehidden".
            if (char.IsControl(character))
            {
                pendingSpace = builder.Length > 0;
                continue;
            }

            // Zero-width and bidi marks carry no text of their own, so they simply go.
            if (character is '\u200B' or '\u200C' or '\u200D' or '\u200E' or '\u200F'
                or '\u202A' or '\u202B' or '\u202C' or '\u202D' or '\u202E'
                or '\uFEFF')
                continue;

            if (char.IsWhiteSpace(character))
            {
                pendingSpace = builder.Length > 0;
                continue;
            }

            if (pendingSpace)
            {
                builder.Append(' ');
                pendingSpace = false;
            }

            builder.Append(character);
        }

        var value = builder.ToString().Trim();
        return value.Length == 0 ? null : value;
    }

    /// <summary>
    /// Cuts to <paramref name="max"/> characters without leaving half of a surrogate pair behind,
    /// which would render as a replacement character in the review table.
    /// </summary>
    public static string Truncate(string value, int max)
    {
        if (value.Length <= max) return value;

        var cut = max;
        if (char.IsHighSurrogate(value[cut - 1])) cut--;
        return value[..cut].TrimEnd();
    }
}
