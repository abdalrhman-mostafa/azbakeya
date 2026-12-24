using System.Collections.Concurrent;
using System.Security.Cryptography;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Configuration;

namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// Development-only object storage: the browser uploads to the API, the API writes the bytes under
/// Storage:LocalRoot, and the API serves them back from the same path.
///
/// It exists because a photo that quietly disappears is worse than a photo that cannot be added. S3
/// needs four settings nobody has on a fresh checkout, and until now an unconfigured server answered
/// 503 on the presign route while the sell form never uploaded anything at all, so a seller's photos
/// were lost with no message. With this in place a local run stores and serves real photos.
///
/// The upload URL is a same-origin path with a one-time token, not a signed S3 URL: the token is
/// remembered in this process, expires with the URL, and is the only thing that lets a PUT write a
/// key. It is registered only in Development (see Program.cs).
/// </summary>
public sealed class LocalObjectStorage : IObjectStorage
{
    /// <summary>Where the upload and read routes live. The browser reaches them through the site.</summary>
    public const string UploadPath = "/api/dev/uploads";

    private const long DefaultMaxBytes = 5 * 1024 * 1024;

    private static readonly Dictionary<string, string> ContentTypeByExtension = new(StringComparer.OrdinalIgnoreCase)
    {
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".png"] = "image/png",
        [".webp"] = "image/webp"
    };

    private readonly ConcurrentDictionary<string, IssuedUpload> _issued = new(StringComparer.Ordinal);

    public LocalObjectStorage(IConfiguration configuration)
    {
        var section = configuration.GetSection("Storage");
        var root = section["LocalRoot"];
        Root = Path.GetFullPath(string.IsNullOrWhiteSpace(root)
            ? Path.Combine(AppContext.BaseDirectory, "App_Data", "uploads")
            : root);
        MaxBytes = section.GetValue("MaxUploadBytes", DefaultMaxBytes);
        _defaultLifetime = TimeSpan.FromSeconds(section.GetValue("UploadUrlTtlSeconds", 900));
        Directory.CreateDirectory(Root);
    }

    private readonly TimeSpan _defaultLifetime;

    /// <summary>The directory the files are written to. Logged at startup so nobody wonders where they went.</summary>
    public string Root { get; }

    public long MaxBytes { get; }

    public bool IsConfigured => true;

    public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime)
    {
        if (sizeBytes <= 0)
            throw new ArgumentOutOfRangeException(nameof(sizeBytes), "A presigned upload needs the size it is for.");

        var expires = DateTimeOffset.UtcNow.Add(lifetime <= TimeSpan.Zero ? _defaultLifetime : lifetime);
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

        // One live upload per key is enough: the browser asks for a URL, uses it, and the confirm
        // step reads the file. A second request for the same key simply replaces the first token.
        // The declared size travels with the token so the PUT can be held to it, which is the local
        // stand-in for the content-length that S3 checks against the signature.
        _issued[objectKey] = new IssuedUpload(token, expires, contentType, sizeBytes);

        var url = $"{UploadPath}/{objectKey}?token={token}";
        return new PresignedUpload(url, objectKey, expires);
    }

    /// <summary>
    /// True when the key may be written with this token. The content type comes from the presign
    /// request rather than from the PUT, so a client cannot upload an HTML page under an image key.
    /// </summary>
    public bool TryAuthorize(string objectKey, string? token, out string contentType) =>
        TryAuthorize(objectKey, token, out contentType, out _);

    /// <summary>
    /// The same check, plus the byte count the URL was issued for. The PUT is refused once it writes
    /// more than that, so the declared size is a ceiling here exactly as it is at S3.
    /// </summary>
    public bool TryAuthorize(string objectKey, string? token, out string contentType, out long sizeBytes)
    {
        contentType = string.Empty;
        sizeBytes = 0;
        if (string.IsNullOrWhiteSpace(token)) return false;
        if (!_issued.TryGetValue(objectKey, out var issued)) return false;
        if (issued.ExpiresAt <= DateTimeOffset.UtcNow)
        {
            _issued.TryRemove(objectKey, out _);
            return false;
        }
        if (!CryptographicOperations.FixedTimeEquals(
                System.Text.Encoding.UTF8.GetBytes(issued.Token),
                System.Text.Encoding.UTF8.GetBytes(token)))
            return false;

        contentType = issued.ContentType;
        sizeBytes = issued.SizeBytes;
        return true;
    }

    /// <summary>
    /// The absolute path a key maps to, or null when the key could escape the root. Keys are built by
    /// the API ("listings/{id}/{id}.jpg"), so anything with ".." or a rooted segment is refused.
    /// </summary>
    public string? PathFor(string objectKey)
    {
        var key = (objectKey ?? string.Empty).Replace('\\', '/').Trim();
        if (key.Length == 0 || key.Length > 400) return null;
        if (key.StartsWith('/') || key.Contains("..", StringComparison.Ordinal)) return null;
        if (key.Any(character => !(char.IsAsciiLetterOrDigit(character) || character is '-' or '_' or '.' or '/')))
            return null;

        var path = Path.GetFullPath(Path.Combine(Root, key));
        return path.StartsWith(Root + Path.DirectorySeparatorChar, StringComparison.Ordinal) ? path : null;
    }

    /// <summary>The content type the file on disk is served with, from its extension.</summary>
    public static string? ContentTypeFor(string objectKey) =>
        ContentTypeByExtension.TryGetValue(Path.GetExtension(objectKey), out var type) ? type : null;

    public Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct)
    {
        var path = PathFor(objectKey);
        if (path is null) return Task.FromResult<StoredObject?>(null);

        var info = new FileInfo(path);
        if (!info.Exists) return Task.FromResult<StoredObject?>(null);

        return Task.FromResult<StoredObject?>(new StoredObject(info.Length, ContentTypeFor(objectKey)));
    }

    /// <summary>Development keeps one copy on disk, so the object is what the browser reads.</summary>
    public Task<string> ServedKeyAsync(string objectKey, CancellationToken ct) =>
        Task.FromResult(objectKey);

    public Task DeleteAsync(string objectKey, CancellationToken ct)
    {
        var path = PathFor(objectKey);
        if (path is not null && File.Exists(path)) File.Delete(path);
        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct)
    {
        var results = new List<StoredObjectInfo>();
        if (!Directory.Exists(Root)) return Task.FromResult<IReadOnlyList<StoredObjectInfo>>(results);

        var directory = Path.Combine(Root, prefix.Replace('\\', '/').Trim('/'));
        if (!Directory.Exists(directory)) return Task.FromResult<IReadOnlyList<StoredObjectInfo>>(results);

        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
        {
            var key = Path.GetRelativePath(Root, file).Replace('\\', '/');
            var info = new FileInfo(file);
            results.Add(new StoredObjectInfo(key, info.Length, new DateTimeOffset(info.LastWriteTimeUtc, TimeSpan.Zero)));
        }

        return Task.FromResult<IReadOnlyList<StoredObjectInfo>>(results);
    }

    /// <summary>
    /// A path on this site, not an absolute URL: the same listing then works on whatever host the
    /// site is reached on (localhost:3000, a phone on the same network, a tunnel) with no setting.
    /// </summary>
    public string PublicUrl(string objectKey) => $"{UploadPath}/{objectKey}";

    public string? ObjectKeyFromUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        var path = url.Split('?', '#')[0];
        var own = $"{UploadPath}/";
        return path.StartsWith(own, StringComparison.Ordinal) ? path[own.Length..] : null;
    }

    private sealed record IssuedUpload(string Token, DateTimeOffset ExpiresAt, string ContentType, long SizeBytes);
}
