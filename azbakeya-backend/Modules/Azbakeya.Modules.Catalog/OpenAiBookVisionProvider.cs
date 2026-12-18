using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// Reads books out of photographs through an OpenAI-compatible chat-completions endpoint.
///
/// The images go up inline as base64 data URLs, so nothing has to be uploaded anywhere and no
/// object-storage bucket is involved. The request is a JSON body with a fixed system prompt, a
/// temperature of zero and a JSON response format, which keeps the answer in the shape the parser
/// expects without pretending it will always be perfect.
///
/// With no key configured the class reports <see cref="IsConfigured"/> false and the endpoint
/// answers 503, so the project builds, tests and runs without credentials.
/// </summary>
public sealed class OpenAiBookVisionProvider : IBookVisionProvider
{
    private const string SystemPrompt = """
        You read photographs of bookshelves and book piles for a used-book marketplace in Egypt.
        List every distinct physical book you can identify. Answer with JSON only.

        For each book return one object:
          {"title": "...", "author": "..." | null, "isbn": "..." | null, "confidence": 0.0-1.0, "note": "..." | null}

        Rules:
        - Transcribe the title exactly as printed, in the script it is printed in. Arabic stays Arabic, English stays English. Never translate, transliterate or invent a title.
        - "author" is the author as printed, or null when the spine does not show one.
        - "isbn" only when the digits are clearly legible on the cover or spine: digits and X only, no hyphens. Never guess or complete an ISBN from a similar book.
        - "confidence" is how sure you are the title is right: 1.0 for a clean, straight spine; below 0.5 when you are reading a fragment or a decorative font.
        - "note" is an optional few words for an uncertain row, for example "spine partly hidden".
        - One object per physical book. No duplicates. Skip anything that is not a book.
        - If no title is legible, return {"books": []} rather than a guess.

        Answer with {"books": [...]} and nothing else.
        """;

    private readonly HttpClient _http;
    private readonly BookVisionOptions _options;
    private readonly ILogger<OpenAiBookVisionProvider> _logger;

    public OpenAiBookVisionProvider(
        HttpClient http,
        IOptions<BookVisionOptions> options,
        ILogger<OpenAiBookVisionProvider> logger)
    {
        _http = http;
        _options = options.Value;
        _logger = logger;
    }

    public bool IsConfigured => _options.IsConfigured;

    public string Model => _options.Model;

    public async Task<VisionResult> DetectAsync(IReadOnlyList<VisionImage> images, CancellationToken ct)
    {
        if (!IsConfigured)
            throw new VisionNotConfiguredException("No vision provider is configured.");

        var parts = new List<object>
        {
            new { type = "text", text = images.Count == 1
                ? "Read the books in this photograph."
                : $"Read the books in these {images.Count} photographs. One list for all of them, no duplicates." }
        };

        foreach (var image in images)
        {
            parts.Add(new
            {
                type = "image_url",
                image_url = new
                {
                    url = $"data:{image.ContentType};base64,{Convert.ToBase64String(image.Bytes)}",
                    detail = "high"
                }
            });
        }

        var payload = new
        {
            model = _options.Model,
            temperature = 0,
            max_tokens = 4000,
            response_format = new { type = "json_object" },
            messages = new object[]
            {
                new { role = "system", content = SystemPrompt },
                new { role = "user", content = parts }
            }
        };

        using var request = new HttpRequestMessage(HttpMethod.Post, _options.Endpoint);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);
        request.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds, 5, 180)));

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, timeout.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new VisionProviderException("The photo reader took too long to answer.");
        }
        catch (HttpRequestException exception)
        {
            throw new VisionProviderException("The photo reader could not be reached.", exception);
        }

        using (response)
        {
            var body = await response.Content.ReadAsStringAsync(ct);

            if (!response.IsSuccessStatusCode)
            {
                // The provider's own body is not logged: it can echo the request, images included.
                _logger.LogWarning("The vision provider answered {Status}.", (int)response.StatusCode);
                throw new VisionProviderException(
                    $"The photo reader refused the request ({(int)response.StatusCode}).");
            }

            var message = ShelfScanParser.ExtractMessage(body);
            return ShelfScanParser.Parse(message);
        }
    }
}
