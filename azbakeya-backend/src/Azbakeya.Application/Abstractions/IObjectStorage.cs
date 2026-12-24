namespace Azbakeya.Application.Abstractions;

public sealed record PresignedUpload(string Url, string ObjectKey, DateTimeOffset ExpiresAt);

public sealed record StoredObject(long SizeBytes, string? ContentType);

public sealed record StoredObjectInfo(string Key, long SizeBytes, DateTimeOffset LastModified);

/// <summary>
/// S3-compatible object storage (AWS S3 in production). Uploads go straight from the browser to the bucket with a
/// short-lived presigned URL; the API never proxies image bytes.
///
/// The size is part of the signature, not a hint. The API only knows what a client says it is about
/// to upload (the object does not exist yet), so it writes that number into the signature: the URL
/// then works for exactly that many bytes, and a client that asked for a 5 MB slot cannot use it to
/// park a 500 MB file in the bucket.
/// </summary>
public interface IObjectStorage
{
    bool IsConfigured { get; }
    PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime);
    Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct);
    Task DeleteAsync(string objectKey, CancellationToken ct);
    Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct);
    string PublicUrl(string objectKey);

    /// <summary>
    /// The key the browser should read for an object the seller uploaded: the smaller copy the API
    /// re-encoded beside it when there is one, and the object itself when there is not.
    /// </summary>
    Task<string> ServedKeyAsync(string objectKey, CancellationToken ct);

    /// <summary>
    /// The object key behind a public URL this storage issued, or null when the URL is not ours.
    /// Deleting a photo needs it: the row holds the URL, the bucket holds the object.
    /// </summary>
    string? ObjectKeyFromUrl(string url);
}
