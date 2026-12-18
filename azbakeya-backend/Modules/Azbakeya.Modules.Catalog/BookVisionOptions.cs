namespace Azbakeya.Modules.Catalog;

/// <summary>
/// Configuration for reading books out of photographs, bound from the <c>Vision</c> section.
///
/// Nothing here is a secret in the repository: the key comes from the environment
/// (<c>Vision__ApiKey</c>) and an empty key means the feature is off, which the endpoint reports as
/// 503 rather than a crash. The endpoint and model are configurable so the same code can point at
/// Azure OpenAI, OpenRouter or another OpenAI-compatible gateway without a rebuild.
/// </summary>
public sealed class BookVisionOptions
{
    /// <summary>"openai" for any OpenAI-compatible chat-completions endpoint.</summary>
    public string Provider { get; init; } = "openai";

    public string ApiKey { get; init; } = "";

    /// <summary>A vision-capable model. gpt-4o reads Arabic and Latin spines; a smaller model is cheaper and worse.</summary>
    public string Model { get; init; } = "gpt-4o";

    /// <summary>The full chat-completions URL, so a gateway only needs this one line changed.</summary>
    public string Endpoint { get; init; } = "https://api.openai.com/v1/chat/completions";

    /// <summary>How long one shelf may take to read. A photo of forty spines is a slow request.</summary>
    public int TimeoutSeconds { get; init; } = 60;

    public bool IsConfigured =>
        string.Equals(Provider, "openai", StringComparison.OrdinalIgnoreCase)
        && !string.IsNullOrWhiteSpace(ApiKey)
        && !string.IsNullOrWhiteSpace(Model)
        && Uri.TryCreate(Endpoint, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps;
}
