using Azbakeya.Modules.Catalog;
using Microsoft.Extensions.Logging.Abstractions;

namespace Azbakeya.UnitTests;

/// <summary>
/// The photo scan without a network and without a model: a fake provider returns a fixed answer,
/// including the answers a real vision model produces when it misbehaves, and every rule that
/// stands between that answer and a listing is checked here.
/// </summary>
public sealed class ShelfScanTests
{
    // ------------------------------------------------------------------ the provider's answer

    [Fact]
    public void Parser_reads_a_fenced_json_object()
    {
        var result = ShelfScanParser.Parse("""
            ```json
            {"books": [{"title": "مئة عام من العزلة", "author": "غابرييل غارسيا ماركيز", "confidence": 0.9}]}
            ```
            """);

        var book = Assert.Single(result.Books);
        Assert.Equal("مئة عام من العزلة", book.Title);
        Assert.Equal(0.9, book.Confidence);
    }

    [Fact]
    public void Parser_reads_a_root_array_with_prose_around_it()
    {
        var result = ShelfScanParser.Parse("""
            Here are the books I could read:
            [{"title": "The Hobbit", "author": "Tolkien", "isbn": "9780261102217"}]
            I hope this helps.
            """);

        var book = Assert.Single(result.Books);
        Assert.Equal("The Hobbit", book.Title);
        Assert.Equal("9780261102217", book.Isbn);
    }

    [Fact]
    public void Parser_accepts_an_authors_array_and_a_string_confidence()
    {
        var result = ShelfScanParser.Parse("""
            {"items": [{"name": "Cairo Modern", "authors": ["Naguib Mahfouz", "Translator"], "score": "0.6"}]}
            """);

        var book = Assert.Single(result.Books);
        Assert.Equal("Cairo Modern", book.Title);
        Assert.Equal("Naguib Mahfouz, Translator", book.Author);
        Assert.Equal(0.6, book.Confidence);
    }

    [Fact]
    public void Parser_refuses_prose_with_no_json_in_it()
    {
        Assert.Throws<VisionProviderException>(() =>
            ShelfScanParser.Parse("I could not read any titles in this photograph."));
    }

    [Fact]
    public void Parser_refuses_empty_content()
    {
        Assert.Throws<VisionProviderException>(() => ShelfScanParser.Parse("   "));
    }

    [Fact]
    public void Parser_notes_an_answer_whose_json_has_no_book_list()
    {
        var result = ShelfScanParser.Parse("""{"shelf": "empty", "count": 0}""");

        Assert.Empty(result.Books);
        Assert.NotEmpty(result.Notes);
    }

    [Fact]
    public void Extract_message_reads_the_chat_completions_envelope()
    {
        var body = """
            {"choices": [{"message": {"role": "assistant", "content": "{\"books\": []}"}}]}
            """;

        Assert.Equal("{\"books\": []}", ShelfScanParser.ExtractMessage(body));
    }

    [Fact]
    public void Extract_message_returns_null_for_a_non_envelope()
    {
        Assert.Null(ShelfScanParser.ExtractMessage("not json"));
        Assert.Null(ShelfScanParser.ExtractMessage(""));
    }

    // ------------------------------------------------------------------ what survives normalisation

    [Fact]
    public void A_row_with_no_readable_title_is_dropped_and_reported()
    {
        var response = ShelfScanService.Normalise(1, new VisionResult(new VisionBook[]
        {
            new("The Hobbit", "Tolkien", null, 0.9, null),
            new("  ", "Unknown", null, 0.8, null),
            new(null, null, null, null, null),
            new("A", null, null, 0.5, null)
        }, Array.Empty<string>()));

        var row = Assert.Single(response.Candidates);
        Assert.Equal("The Hobbit", row.Title);
        Assert.Contains(response.Warnings, warning => warning.Contains("3 rows had no readable title"));
    }

    [Fact]
    public void An_isbn_ten_is_converted_and_a_wrong_check_digit_is_cleared()
    {
        var response = ShelfScanService.Normalise(1, new VisionResult(new VisionBook[]
        {
            new("Book one", null, "0-306-40615-2", 0.9, null),
            new("Book two", null, "9780261102218", 0.9, null),
            new("Book three", null, "978-0-261-10221-7", 0.9, null)
        }, Array.Empty<string>()));

        Assert.Equal("9780306406157", response.Candidates[0].Isbn);
        Assert.Null(response.Candidates[1].Isbn);
        Assert.Equal("9780261102217", response.Candidates[2].Isbn);
        Assert.Contains(response.Warnings, warning => warning.Contains("1 ISBN read from the photo"));
    }

    [Fact]
    public void The_same_book_read_twice_is_kept_once()
    {
        var response = ShelfScanService.Normalise(2, new VisionResult(new VisionBook[]
        {
            new("The Hobbit", "Tolkien", null, 0.9, null),
            new("the hobbit", "TOLKIEN", null, 0.8, null),
            new("Another book", null, "9780261102217", 0.9, null),
            new("A third edition of it", null, "9780261102217", 0.9, null)
        }, Array.Empty<string>()));

        Assert.Equal(2, response.Candidates.Count);
        Assert.Contains(response.Warnings, warning => warning.Contains("2 duplicates were left out"));
    }

    [Fact]
    public void A_scan_stops_at_the_row_cap_and_says_how_many_were_left()
    {
        var books = Enumerable.Range(1, 55)
            .Select(index => new VisionBook($"Book {index}", null, null, 0.9, null))
            .ToArray();

        var response = ShelfScanService.Normalise(1, new VisionResult(books, Array.Empty<string>()));

        Assert.Equal(ShelfScanService.MaxCandidates, response.Candidates.Count);
        Assert.Equal(55, response.Detected);
        Assert.Equal(ShelfScanService.MaxCandidates, response.Returned);
        Assert.Contains(response.Warnings, warning => warning.Contains("15 more were left out"));
    }

    [Fact]
    public void Confidence_is_clamped_and_a_missing_one_is_marked_uncertain()
    {
        var response = ShelfScanService.Normalise(1, new VisionResult(new VisionBook[]
        {
            new("Too sure", null, null, 3.5, null),
            new("Below zero", null, null, -2, null),
            new("No score", null, null, null, null)
        }, Array.Empty<string>()));

        Assert.Equal(1, response.Candidates[0].Confidence);
        Assert.Equal(0, response.Candidates[1].Confidence);
        Assert.Equal(0.5, response.Candidates[2].Confidence);
        Assert.Contains(response.Warnings, warning => warning.Contains("without a confidence score"));
    }

    [Fact]
    public void Control_characters_and_bidi_marks_are_stripped_from_every_field()
    {
        var response = ShelfScanService.Normalise(1, new VisionResult(new VisionBook[]
        {
            new("\u200Fمئة عام\tمن\nالعزلة\u200E", "  ماركيز  ", null, 0.9, "spine\u0000hidden")
        }, Array.Empty<string>()));

        var row = Assert.Single(response.Candidates);
        Assert.Equal("مئة عام من العزلة", row.Title);
        Assert.Equal("ماركيز", row.Author);
        Assert.Equal("spine hidden", row.Note);
    }

    [Fact]
    public void An_overlong_title_is_cut_and_reported()
    {
        var response = ShelfScanService.Normalise(1, new VisionResult(new VisionBook[]
        {
            new(new string('x', 5000), null, null, 0.9, null)
        }, Array.Empty<string>()));

        var row = Assert.Single(response.Candidates);
        Assert.Equal(ShelfScanService.MaxTitleLength, row.Title.Length);
        Assert.Contains(response.Warnings, warning => warning.Contains("shortened"));
    }

    [Fact]
    public void The_providers_own_notes_are_carried_through()
    {
        var response = ShelfScanService.Normalise(1, new VisionResult(
            Array.Empty<VisionBook>(), new[] { "No books were recognised in the photos." }));

        Assert.Empty(response.Candidates);
        Assert.Contains("No books were recognised in the photos.", response.Warnings);
    }

    // ------------------------------------------------------------------ images

    [Theory]
    [InlineData(new byte[] { 0xFF, 0xD8, 0xFF, 0xE0 }, "image/jpeg")]
    [InlineData(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, "image/png")]
    public void An_image_is_identified_by_its_bytes(byte[] bytes, string expected)
    {
        Assert.Equal(expected, ShelfScanService.SniffImageType(bytes));
    }

    [Fact]
    public void A_webp_is_identified_by_its_bytes()
    {
        var bytes = new byte[16];
        "RIFF"u8.CopyTo(bytes);
        "WEBP"u8.CopyTo(bytes.AsSpan(8));

        Assert.Equal("image/webp", ShelfScanService.SniffImageType(bytes));
    }

    [Fact]
    public void A_pdf_renamed_as_a_photo_is_refused()
    {
        Assert.Null(ShelfScanService.SniffImageType("%PDF-1.7"u8));
        Assert.Null(ShelfScanService.SniffImageType(Array.Empty<byte>()));
    }

    // ------------------------------------------------------------------ the service around it

    [Fact]
    public async Task A_scan_with_no_key_configured_says_so_instead_of_calling_out()
    {
        var service = new ShelfScanService(
            new FakeVision(Books(), configured: false), NullLogger<ShelfScanService>.Instance);

        await Assert.ThrowsAsync<VisionNotConfiguredException>(() => service.ScanAsync(new[] { Jpeg() }, default));
    }

    [Fact]
    public async Task A_scan_returns_the_providers_rows_cleaned()
    {
        var service = new ShelfScanService(new FakeVision(Books()), NullLogger<ShelfScanService>.Instance);

        var response = await service.ScanAsync(new[] { Jpeg(), Jpeg() }, default);

        Assert.Equal(2, response.Images);
        Assert.Equal(2, response.Candidates.Count);
        Assert.Equal("fake-vision", response.Model);
        Assert.Equal("The Hobbit", response.Candidates[0].Title);
    }

    [Fact]
    public async Task A_scan_refuses_more_photos_than_the_cap()
    {
        var service = new ShelfScanService(new FakeVision(Books()), NullLogger<ShelfScanService>.Instance);
        var images = Enumerable.Range(0, ShelfScanService.MaxImages + 1).Select(_ => Jpeg()).ToArray();

        await Assert.ThrowsAsync<ArgumentException>(() => service.ScanAsync(images, default));
    }

    [Fact]
    public async Task A_scan_refuses_an_oversized_photo()
    {
        var service = new ShelfScanService(new FakeVision(Books()), NullLogger<ShelfScanService>.Instance);
        var huge = new VisionImage("image/jpeg", new byte[ShelfScanService.MaxImageBytes + 1]);

        await Assert.ThrowsAsync<ArgumentException>(() => service.ScanAsync(new[] { huge }, default));
    }

    [Fact]
    public async Task A_scan_refuses_a_file_that_is_not_an_image()
    {
        var service = new ShelfScanService(new FakeVision(Books()), NullLogger<ShelfScanService>.Instance);
        var pdf = new VisionImage("image/jpeg", "%PDF-1.7"u8.ToArray());

        await Assert.ThrowsAsync<ArgumentException>(() => service.ScanAsync(new[] { pdf }, default));
    }

    [Fact]
    public async Task A_provider_failure_surfaces_as_a_provider_error()
    {
        var service = new ShelfScanService(new ThrowingVision(), NullLogger<ShelfScanService>.Instance);

        await Assert.ThrowsAsync<VisionProviderException>(() => service.ScanAsync(new[] { Jpeg() }, default));
    }

    // ------------------------------------------------------------------ helpers

    private static VisionImage Jpeg() =>
        new("image/jpeg", new byte[] { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46 });

    private static VisionResult Books() => new(new VisionBook[]
    {
        new("The Hobbit", "Tolkien", "9780261102217", 0.9, null),
        new("مئة عام من العزلة", "ماركيز", null, 0.7, "spine partly hidden")
    }, Array.Empty<string>());

    private sealed class FakeVision(VisionResult result, bool configured = true) : IBookVisionProvider
    {
        public bool IsConfigured => configured;

        public string Model => "fake-vision";

        public Task<VisionResult> DetectAsync(IReadOnlyList<VisionImage> images, CancellationToken ct) =>
            Task.FromResult(result);
    }

    private sealed class ThrowingVision : IBookVisionProvider
    {
        public bool IsConfigured => true;

        public string Model => "fake-vision";

        public Task<VisionResult> DetectAsync(IReadOnlyList<VisionImage> images, CancellationToken ct) =>
            throw new VisionProviderException("The photo reader did not answer.");
    }
}
