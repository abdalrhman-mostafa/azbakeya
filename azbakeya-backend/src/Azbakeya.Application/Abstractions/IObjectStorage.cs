namespace Azbakeya.Application.Abstractions;

public sealed record PresignedUpload(string Url, string ObjectKey, DateTimeOffset ExpiresAt);

public sealed record StoredObject(long SizeBytes, string? ContentType);

public sealed record StoredObjectInfo(string Key, long SizeBytes, DateTimeOffset LastModified);

/// <summary>
/// Cloudflare R2 (S3-compatible) object storage. Uploads go straight from the browser to R2 with a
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
}
