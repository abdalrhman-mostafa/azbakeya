namespace Azbakeya.Modules.Catalog;

/// <summary>
/// One photograph on its way to the vision model. The bytes live in this request only: they are
/// never written to storage, and nothing keeps them after the response.
/// </summary>
public sealed record VisionImage(string ContentType, byte[] Bytes);

/// <summary>
/// One book as the model read it. Every field is untrusted text: the model can return a title of
/// ten thousand characters, an ISBN that fails its check digit, or the same book twice.
/// </summary>
public sealed record VisionBook(string? Title, string? Author, string? Isbn, double? Confidence, string? Note);

public sealed record VisionResult(IReadOnlyList<VisionBook> Books, IReadOnlyList<string> Notes);

/// <summary>One row of the review table: cleaned, checked, and safe to show a seller.</summary>
public sealed record ShelfCandidate(
    int Index,
    string Title,
    string? Author,
    string? Isbn,
    double Confidence,
    string? Note);

public sealed record ShelfScanResponse(
    int Images,
    int Detected,
    int Returned,
    IReadOnlyList<ShelfCandidate> Candidates,
    IReadOnlyList<string> Warnings,
    string Model);

/// <summary>
/// Reads books out of photographs. The only implementation today is an OpenAI-compatible vision
/// endpoint, chosen because the project already talks to JSON HTTP APIs with plain HttpClient and
/// that shape also reaches Azure OpenAI, OpenRouter and the other compatible gateways.
/// </summary>
public interface IBookVisionProvider
{
    /// <summary>False when no key is configured, so the endpoint can answer 503 instead of failing.</summary>
    bool IsConfigured { get; }

    string Model { get; }

    Task<VisionResult> DetectAsync(IReadOnlyList<VisionImage> images, CancellationToken ct);
}

public sealed class VisionNotConfiguredException(string message) : Exception(message);

public sealed class VisionProviderException(string message, Exception? inner = null) : Exception(message, inner);
