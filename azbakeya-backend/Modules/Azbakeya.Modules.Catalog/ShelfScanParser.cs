using System.Text.Json;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// Reads the model's answer. A vision model is asked for JSON and mostly returns JSON, but "mostly"
/// is not a contract: it wraps the object in a markdown fence, puts a sentence in front of it, names
/// the array <c>books</c> on one run and <c>items</c> on the next, or returns a number where a
/// string was asked for. All of that is tolerated here, and nothing beyond it is: a response with no
/// list in it is an error, not an empty shelf.
///
/// Nothing in this file trusts the content. The strings it returns are still raw; cleaning, length
/// limits, ISBN checks and de-duplication happen in <see cref="ShelfScanService"/>.
/// </summary>
public static class ShelfScanParser
{
    /// <summary>The message text inside an OpenAI-style chat-completions envelope.</summary>
    public static string? ExtractMessage(string? body)
    {
        if (string.IsNullOrWhiteSpace(body)) return null;

        try
        {
            using var document = JsonDocument.Parse(body);
            if (document.RootElement.ValueKind != JsonValueKind.Object) return null;
            if (!document.RootElement.TryGetProperty("choices", out var choices)
                || choices.ValueKind != JsonValueKind.Array
                || choices.GetArrayLength() == 0)
                return null;

            var first = choices[0];
            if (!first.TryGetProperty("message", out var message)
                || !message.TryGetProperty("content", out var content))
                return null;

            return content.ValueKind switch
            {
                JsonValueKind.String => content.GetString(),
                // Some gateways answer with the content split into parts.
                JsonValueKind.Array => string.Concat(content.EnumerateArray().Select(part =>
                    part.ValueKind == JsonValueKind.Object
                    && part.TryGetProperty("text", out var text)
                    && text.ValueKind == JsonValueKind.String
                        ? text.GetString()
                        : null)),
                _ => null
            };
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public static VisionResult Parse(string? content)
    {
        var text = content?.Trim();
        if (string.IsNullOrEmpty(text))
            throw new VisionProviderException("The photo reader returned nothing.");

        var json = SliceJson(StripFence(text))
            ?? throw new VisionProviderException("The photo reader did not return the list of books it was asked for.");

        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(json, new JsonDocumentOptions
            {
                AllowTrailingCommas = true,
                MaxDepth = 8
            });
        }
        catch (JsonException exception)
        {
            throw new VisionProviderException("The photo reader returned text that is not a list of books.", exception);
        }

        using (document)
        {
            var books = new List<VisionBook>();
            var notes = new List<string>();

            foreach (var element in BookElements(document.RootElement, notes))
            {
                if (element.ValueKind != JsonValueKind.Object) continue;

                books.Add(new VisionBook(
                    Text(element, "title", "name"),
                    Text(element, "author", "authors", "writer"),
                    Text(element, "isbn", "isbn13", "isbn_13"),
                    Number(element, "confidence", "score", "certainty"),
                    Text(element, "note", "notes", "reason")));
            }

            if (books.Count == 0 && notes.Count == 0)
                notes.Add("No books were recognised in the photos.");

            return new VisionResult(books, notes);
        }
    }

    private static string StripFence(string text)
    {
        if (!text.StartsWith("```", StringComparison.Ordinal)) return text;

        var firstBreak = text.IndexOf('\n');
        if (firstBreak >= 0) text = text[(firstBreak + 1)..];

        var lastFence = text.LastIndexOf("```", StringComparison.Ordinal);
        if (lastFence >= 0) text = text[..lastFence];

        return text.Trim();
    }

    /// <summary>The outermost JSON object or array in the text, with anything around it dropped.</summary>
    private static string? SliceJson(string text)
    {
        var objectStart = text.IndexOf('{');
        var arrayStart = text.IndexOf('[');
        var start = objectStart < 0 ? arrayStart
            : arrayStart < 0 ? objectStart
            : Math.Min(objectStart, arrayStart);
        if (start < 0) return null;

        var close = text[start] == '{' ? '}' : ']';
        var end = text.LastIndexOf(close);
        if (end <= start) return null;

        return text[start..(end + 1)];
    }

    private static List<JsonElement> BookElements(JsonElement root, List<string> notes)
    {
        if (root.ValueKind == JsonValueKind.Array) return root.EnumerateArray().ToList();

        if (root.ValueKind == JsonValueKind.Object)
        {
            foreach (var name in new[] { "books", "items", "candidates", "results" })
            {
                if (TryProperty(root, out var named, name) && named.ValueKind == JsonValueKind.Array)
                    return named.EnumerateArray().ToList();
            }

            // The property name is the model's choice; any single array on the object will do.
            foreach (var property in root.EnumerateObject())
            {
                if (property.Value.ValueKind == JsonValueKind.Array)
                    return property.Value.EnumerateArray().ToList();
            }
        }

        notes.Add("The photo reader answered with JSON that had no list of books in it.");
        return new List<JsonElement>();
    }

    private static bool TryProperty(JsonElement element, out JsonElement value, params string[] names)
    {
        foreach (var property in element.EnumerateObject())
        {
            foreach (var name in names)
            {
                if (!string.Equals(property.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
                value = property.Value;
                return true;
            }
        }

        value = default;
        return false;
    }

    private static string? Text(JsonElement element, params string[] names)
    {
        if (!TryProperty(element, out var value, names)) return null;

        return value.ValueKind switch
        {
            JsonValueKind.String => value.GetString(),
            JsonValueKind.Number => value.ToString(),
            // "authors": ["A", "B"] is a common shape for the same field.
            JsonValueKind.Array => string.Join(", ", value.EnumerateArray()
                .Where(part => part.ValueKind == JsonValueKind.String)
                .Select(part => part.GetString())
                .Where(part => !string.IsNullOrWhiteSpace(part))),
            _ => null
        };
    }

    private static double? Number(JsonElement element, params string[] names)
    {
        if (!TryProperty(element, out var value, names)) return null;

        if (value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number)) return number;
        if (value.ValueKind == JsonValueKind.String
            && double.TryParse(value.GetString(), System.Globalization.NumberStyles.Float,
                System.Globalization.CultureInfo.InvariantCulture, out var parsed))
            return parsed;

        return null;
    }
}
