namespace Azbakeya.Application.Abstractions;

public sealed record PresignedUpload(string Url, string ObjectKey, DateTimeOffset ExpiresAt);

public sealed record StoredObject(long SizeBytes, string? ContentType);

public sealed record StoredObjectInfo(string Key, long SizeBytes, DateTimeOffset LastModified);

/// <summary>
/// Cloudflare R2 (S3-compatible) object storage. Uploads go straight from the browser to R2 with a
/// short-lived presigned URL; the API never proxies image bytes.
/// </summary>
public interface IObjectStorage
{
    bool IsConfigured { get; }
    PresignedUpload CreateUploadUrl(string objectKey, string contentType, TimeSpan lifetime);
    Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct);
    Task DeleteAsync(string objectKey, CancellationToken ct);
    Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct);
    string PublicUrl(string objectKey);
}
