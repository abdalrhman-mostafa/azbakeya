namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// Which object keys the anonymous read route may serve.
///
/// The bucket holds more than photographs. The nightly database dump is written into it beside the
/// photos, and a route that serves any key in the bucket serves that too - to anyone who can find
/// or guess the name, with no session and no signature. A dump is the whole database.
///
/// So the rule is one prefix and nothing else: a key the site draws a photo from starts with
/// listings/, and every other key belongs to something that is not a photograph. Traversal is
/// refused here as well, so a key that climbs out of the prefix with .. is not a photo key however
/// it is spelled, and a key that stops at the folder is not one either.
/// </summary>
public static class ServedKeys
{
    /// <summary>The only prefix a visitor may read through the API.</summary>
    public const string Photos = "listings/";

    public static bool IsPhoto(string? objectKey)
    {
        if (string.IsNullOrWhiteSpace(objectKey)) return false;

        var key = objectKey.TrimStart('/');
        if (!key.StartsWith(Photos, StringComparison.Ordinal)) return false;
        if (key.Contains("..", StringComparison.Ordinal)) return false;
        if (key.Contains('\\', StringComparison.Ordinal)) return false;

        // The remainder has to name an object, not the folder itself.
        return key.Length > Photos.Length && !key.EndsWith('/');
    }
}
