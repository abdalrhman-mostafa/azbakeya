using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Azbakeya.Modules.Catalog;

/// <summary>What a catalogue lookup knows about one ISBN. Everything but the ISBN may be null: a miss is not a guess.</summary>
public sealed record IsbnCover(string Isbn, string? CoverUrl, string? Publisher, string? Language, int? PageCount);

/// <summary>
/// The ISBN lookup the sheet importer uses, on the server and in batches.
///
/// It is the same two sources, in the same order, as the site's own /isbn route: Google Books first
/// because its records carry the publisher and the page count, Open Library second because it is the
/// one with an Arabic catalogue. A source that is down or rate limited is not a miss - the next
/// source answers - and nothing is invented: an ISBN neither source knows comes back with every
/// field null, and the sheet's own cell stays as the seller wrote it.
///
/// One lookup per ISBN, cached for a week: a sheet of five hundred rows is a few hundred lookups
/// once, and a re-import of the same sheet is free. The work is capped at a few in flight at a time
/// so a big sheet does not turn into a burst the sources answer with 429s.
/// </summary>
public sealed class IsbnCoverLookup
{
    /// <summary>How many ISBNs one request may ask about.</summary>
    public const int MaxPerRequest = 60;

    /// <summary>How many lookups are in flight at once. Google Books answers a burst with a 429.</summary>
    private const int MaxConcurrency = 4;

    private static readonly TimeSpan UpstreamTimeout = TimeSpan.FromSeconds(8);
    private static readonly TimeSpan CacheFor = TimeSpan.FromDays(7);

    private readonly HttpClient _http;
    private readonly IMemoryCache _cache;
    private readonly ILogger<IsbnCoverLookup> _logger;

    public IsbnCoverLookup(HttpClient http, IMemoryCache cache, ILogger<IsbnCoverLookup>? logger = null)
    {
        _http = http;
        _cache = cache;
        _logger = logger ?? NullLogger<IsbnCoverLookup>.Instance;
        if (_http.Timeout == Timeout.InfiniteTimeSpan || _http.Timeout > UpstreamTimeout)
            _http.Timeout = UpstreamTimeout;
    }

    /// <summary>
    /// One entry per ISBN asked for, in the order asked, each with what was found or with nulls.
    /// </summary>
    public async Task<IReadOnlyList<IsbnCover>> LookupAsync(IReadOnlyList<string> isbns, CancellationToken ct)
    {
        var results = new ConcurrentDictionary<string, IsbnCover>(StringComparer.Ordinal);
        using var gate = new SemaphoreSlim(MaxConcurrency, MaxConcurrency);

        var tasks = isbns.Distinct(StringComparer.Ordinal).Select(async isbn =>
        {
            await gate.WaitAsync(ct);
            try
            {
                results[isbn] = await OneAsync(isbn, ct);
            }
            finally
            {
                gate.Release();
            }
        });

        await Task.WhenAll(tasks);

        return isbns
            .Distinct(StringComparer.Ordinal)
            .Select(isbn => results.TryGetValue(isbn, out var found) ? found : new IsbnCover(isbn, null, null, null, null))
            .ToList();
    }

    /// <summary>A valid ISBN-10 or ISBN-13, cleaned of dashes and spaces. Null for anything else.</summary>
    public static string? CleanIsbn(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var clean = new string(raw.Where(c => char.IsAsciiDigit(c) || c is 'X' or 'x').ToArray()).ToUpperInvariant();
        if (clean.Length == 13) return ListingValidator.IsValidIsbn13(clean) ? clean : null;
        if (clean.Length != 10) return null;
        return BulkImportService.ParseIsbn(clean) is not null ? clean : null;
    }

    private async Task<IsbnCover> OneAsync(string isbn, CancellationToken ct)
    {
        if (_cache.TryGetValue(isbn, out IsbnCover? cached) && cached is not null) return cached;

        var found = await FromGoogleAsync(isbn, ct) ?? await FromOpenLibraryAsync(isbn, ct)
                    ?? new IsbnCover(isbn, null, null, null, null);

        // A miss is cached too: an ISBN neither source knows today is very unlikely to be known in
        // an hour, and a seller who imports the same sheet twice should not cost two lookups.
        _cache.Set(isbn, found, CacheFor);
        return found;
    }

    private async Task<IsbnCover?> FromGoogleAsync(string isbn, CancellationToken ct)
    {
        try
        {
            using var response = await _http.GetAsync(
                $"https://www.googleapis.com/books/v1/volumes?q=isbn:{Uri.EscapeDataString(isbn)}&maxResults=5&country=US",
                HttpCompletionOption.ResponseHeadersRead, ct);

            // A quota refusal is the source being unavailable, not the book being unknown.
            if (!response.IsSuccessStatusCode) return null;
            if (!IsJson(response)) return null;

            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var body = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!body.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
                return null;

            foreach (var item in items.EnumerateArray())
            {
                if (!item.TryGetProperty("volumeInfo", out var info)) continue;
                if (!info.TryGetProperty("title", out var titleElement) || titleElement.ValueKind != JsonValueKind.String)
                    continue;

                // Google sometimes answers with a different edition; only the ISBN asked for counts.
                if (info.TryGetProperty("industryIdentifiers", out var identifiers)
                    && identifiers.ValueKind == JsonValueKind.Array)
                {
                    var known = identifiers.EnumerateArray()
                        .Where(id => id.TryGetProperty("identifier", out var value) && value.ValueKind == JsonValueKind.String)
                        .Select(id => CleanDigits(id.GetProperty("identifier").GetString()))
                        .Where(value => value.Length > 0)
                        .ToList();
                    if (known.Count > 0 && !known.Contains(isbn, StringComparer.Ordinal)) continue;
                }

                string? cover = null;
                if (info.TryGetProperty("imageLinks", out var images))
                {
                    cover = Text(images, "thumbnail") ?? Text(images, "smallThumbnail");
                }

                int? pages = null;
                if (info.TryGetProperty("pageCount", out var pageElement)
                    && pageElement.ValueKind == JsonValueKind.Number
                    && pageElement.TryGetInt32(out var count) && count > 0)
                    pages = count;

                return new IsbnCover(isbn, Secure(cover), Text(info, "publisher"), Text(info, "language"), pages);
            }

            return null;
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            _logger.LogInformation(ex, "Google Books did not answer for {Isbn}; trying Open Library.", isbn);
            return null;
        }
    }

    private async Task<IsbnCover?> FromOpenLibraryAsync(string isbn, CancellationToken ct)
    {
        try
        {
            using var response = await _http.GetAsync(
                $"https://openlibrary.org/api/books?bibkeys=ISBN:{Uri.EscapeDataString(isbn)}&format=json&jscmd=data",
                HttpCompletionOption.ResponseHeadersRead, ct);

            if (!response.IsSuccessStatusCode) return null;
            if (!IsJson(response)) return null;

            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var body = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!body.RootElement.TryGetProperty($"ISBN:{isbn}", out var book)) return null;
            if (!book.TryGetProperty("title", out var titleElement) || titleElement.ValueKind != JsonValueKind.String)
                return null;

            string? cover = null;
            if (book.TryGetProperty("cover", out var coverElement))
                cover = Text(coverElement, "medium") ?? Text(coverElement, "large") ?? Text(coverElement, "small");

            string? publisher = null;
            if (book.TryGetProperty("publishers", out var publishers) && publishers.ValueKind == JsonValueKind.Array)
                publisher = publishers.EnumerateArray()
                    .Select(entry => Text(entry, "name"))
                    .FirstOrDefault(name => !string.IsNullOrWhiteSpace(name));

            int? pages = null;
            if (book.TryGetProperty("number_of_pages", out var pageElement)
                && pageElement.ValueKind == JsonValueKind.Number
                && pageElement.TryGetInt32(out var count) && count > 0)
                pages = count;

            // Open Library's records carry no language field in this response, so the sheet's own
            // language cell is left alone rather than filled with a guess.
            return new IsbnCover(isbn, Secure(cover), publisher, null, pages);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            _logger.LogInformation(ex, "Open Library did not answer for {Isbn}.", isbn);
            return null;
        }
    }

    private static bool IsJson(HttpResponseMessage response) =>
        response.Content.Headers.ContentType?.MediaType?.Contains("json", StringComparison.OrdinalIgnoreCase) == true;

    private static string? Text(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? NullIfBlank(value.GetString())
            : null;

    private static string? NullIfBlank(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string CleanDigits(string? value) =>
        value is null ? string.Empty : new string(value.Where(c => char.IsAsciiDigit(c) || c is 'X' or 'x').ToArray()).ToUpperInvariant();

    /// <summary>Google and Open Library both still hand out http image URLs; the site only renders https.</summary>
    private static string? Secure(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        var value = url.Trim();
        if (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
            value = "https://" + value[7..];
        return Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps
            ? value
            : null;
    }
}
