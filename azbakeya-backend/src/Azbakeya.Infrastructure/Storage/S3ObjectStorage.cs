using System.Collections.Concurrent;
using System.Security.Cryptography;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Configuration;

namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// Object storage over the S3 API: AWS S3 in production, and any S3-compatible service that speaks
/// the same protocol. The deployment sets <c>Storage:Endpoint</c> to the service's endpoint and
/// <c>Storage:Region</c> to the bucket's own region, which is what AWS S3 expects; an S3-compatible
/// provider that signs with "auto" wants an empty region instead. The class was named for one such
/// provider and is named for the protocol now, because the bucket behind it is AWS S3 and the name
/// cost a reader an afternoon.
///
/// The browser used to PUT straight to the bucket with a presigned URL. That does not work on the
/// site: its Content-Security-Policy is <c>connect-src 'self'</c>, so the browser refuses the
/// cross-origin upload before a byte leaves the page, and the seller sees "One photo was not added"
/// with no photo and no reason. The upload now goes to a route on this API instead, which streams the
/// bytes to the bucket. The URL the browser is given is a same-origin path with a one-time token, so
/// the policy stays as strict as it is and the bucket needs no CORS rule either.
/// </summary>
public sealed class S3ObjectStorage : IObjectStorage, IDisposable
{
    /// <summary>Where the browser uploads and reads photos. Same origin, so the CSP allows it.</summary>
    public const string UploadPath = "/api/uploads";

    private readonly IAmazonS3? _client;
    private readonly string _bucket = string.Empty;
    // Kept only so ObjectKeyFromUrl can still recognise a cover URL written before photos were
    // read through this API. Nothing hands this value out any more.
    private readonly string _publicBaseUrl = string.Empty;
    private readonly TimeSpan _defaultLifetime;
    private readonly ConcurrentDictionary<string, IssuedUpload> _issued = new(StringComparer.Ordinal);

    public S3ObjectStorage(IConfiguration configuration)
    {
        var section = configuration.GetSection("Storage");
        var endpoint = section["Endpoint"];
        var accessKey = section["AccessKey"];
        var secretKey = section["SecretKey"];
        _bucket = section["Bucket"] ?? string.Empty;
        _publicBaseUrl = (section["PublicBaseUrl"] ?? string.Empty).TrimEnd('/');
        _defaultLifetime = TimeSpan.FromSeconds(section.GetValue("UploadUrlTtlSeconds", 900));

        IsConfigured = !string.IsNullOrWhiteSpace(endpoint)
                       && !string.IsNullOrWhiteSpace(accessKey)
                       && !string.IsNullOrWhiteSpace(secretKey)
                       && !string.IsNullOrWhiteSpace(_bucket);

        if (!IsConfigured) return;

        _client = new AmazonS3Client(
            new BasicAWSCredentials(accessKey, secretKey),
            new AmazonS3Config
            {
                ServiceURL = endpoint,
                ForcePathStyle = true,
                AuthenticationRegion = section["Region"] ?? "auto",
                Timeout = TimeSpan.FromSeconds(30)
            });
    }

    public bool IsConfigured { get; }

    public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime)
    {
        if (sizeBytes <= 0)
            throw new ArgumentOutOfRangeException(nameof(sizeBytes), "A presigned upload needs the size it is for.");

        _ = _client ?? throw new InvalidOperationException("Object storage is not configured.");
        var expires = DateTimeOffset.UtcNow.Add(lifetime <= TimeSpan.Zero ? _defaultLifetime : lifetime);
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

        // One live upload per key is enough: the browser asks for a URL, uses it, and the confirm
        // step reads the object. The declared size travels with the token so the upload route can
        // hold the body to it, which is what the content-length in a presigned signature used to do.
        _issued[objectKey] = new IssuedUpload(token, expires, contentType, sizeBytes);

        return new PresignedUpload($"{UploadPath}/{objectKey}?token={token}", objectKey, expires);
    }

    /// <summary>
    /// True when this key may be written with this token, and the content type and size it was
    /// issued for. The type comes from the presign request rather than from the upload, so a client
    /// cannot put an HTML page under an image key.
    /// </summary>
    public bool TryAuthorizeUpload(string objectKey, string? token, out string contentType, out long sizeBytes)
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

    /// <summary>Writes one object, at the content type and size the presign approved.</summary>
    public async Task WriteAsync(string objectKey, string contentType, long sizeBytes, Stream body, CancellationToken ct)
    {
        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");

        await client.PutObjectAsync(new PutObjectRequest
        {
            BucketName = _bucket,
            Key = objectKey,
            InputStream = body,
            ContentType = contentType,
            AutoCloseStream = false,
            // The SDK's default is a chunked body with a trailing checksum ("aws-chunked"), which
            // not every S3-compatible store accepts and which changes the bytes that land. The length
            // is known here, so a plain signed body is both the safe shape and the exact one.
            UseChunkEncoding = false,
            DisableDefaultChecksumValidation = true,
            Headers = { ContentLength = sizeBytes }
        }, ct);

        // One upload per URL.
        _issued.TryRemove(objectKey, out _);
    }

    /// <summary>The stored object, or null when there is nothing at that key.</summary>
    public async Task<(Stream Stream, string ContentType)?> OpenReadAsync(string objectKey, CancellationToken ct)
    {
        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");
        try
        {
            var response = await client.GetObjectAsync(new GetObjectRequest
            {
                BucketName = _bucket,
                Key = objectKey
            }, ct);

            return (response.ResponseStream, response.Headers.ContentType ?? "application/octet-stream");
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task<StoredObject?> StatAsync(string objectKey, CancellationToken ct)
    {
        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");
        try
        {
            var meta = await client.GetObjectMetadataAsync(new GetObjectMetadataRequest
            {
                BucketName = _bucket,
                Key = objectKey
            }, ct);

            return new StoredObject(meta.ContentLength, meta.Headers.ContentType);
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    /// <summary>
    /// The re-encoded copy sits beside the original under the same name and a WebP extension, so a
    /// listing that was uploaded before the copy existed still resolves to its original.
    /// </summary>
    public async Task<string> ServedKeyAsync(string objectKey, CancellationToken ct)
    {
        var copy = PhotoMaster.KeyFor(objectKey);
        if (!string.Equals(copy, objectKey, StringComparison.Ordinal) && await StatAsync(copy, ct) is not null)
            return copy;
        return objectKey;
    }

    public async Task DeleteAsync(string objectKey, CancellationToken ct)
    {
        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");

        // A photo is two objects: the original the seller sent and the copy the site serves. Deleting
        // one and leaving the other behind would quietly keep the megabytes the resize was meant to
        // save, so the stem is listed and everything under it goes. Keys are a GUID under a listing
        // id, so a stem matches one photo and nothing else.
        var keys = new List<string> { objectKey };
        try
        {
            var stem = Path.ChangeExtension(objectKey, null);
            if (!string.IsNullOrEmpty(stem))
                keys.AddRange((await ListAsync(stem, ct)).Select(item => item.Key));
        }
        catch (AmazonS3Exception)
        {
            // The listing is a tidy-up. The object the caller named still has to go.
        }

        foreach (var key in keys.Distinct(StringComparer.Ordinal))
            await client.DeleteObjectAsync(new DeleteObjectRequest { BucketName = _bucket, Key = key }, ct);
    }

    public async Task<IReadOnlyList<StoredObjectInfo>> ListAsync(string prefix, CancellationToken ct)
    {
        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");
        var results = new List<StoredObjectInfo>();
        string? continuation = null;

        do
        {
            var response = await client.ListObjectsV2Async(new ListObjectsV2Request
            {
                BucketName = _bucket,
                Prefix = prefix,
                ContinuationToken = continuation
            }, ct);

            foreach (var item in response.S3Objects)
            {
                results.Add(new StoredObjectInfo(item.Key, item.Size ?? 0,
                    new DateTimeOffset(DateTime.SpecifyKind(item.LastModified ?? DateTime.UtcNow, DateTimeKind.Utc))));
            }

            continuation = response.IsTruncated == true ? response.NextContinuationToken : null;
        }
        while (continuation is not null);

        return results;
    }

    /// <summary>
    /// Where the browser reads the photo from: this site's own read route, never the bucket.
    ///
    /// An object-store URL only serves bytes when the bucket's permissions allow it, and that is
    /// the bucket's business, not this application's: on 2026-12-25 this bucket answered anonymous
    /// GetObject for every object it held. The API already holds credentials, so it reads the object
    /// and streams it back, and the browser only ever sees this site whatever the bucket allows.
    /// <c>Storage:PublicBaseUrl</c> is therefore ignored, and Program.cs says so once at startup
    /// when a deployment still sets it.
    /// </summary>
    public string PublicUrl(string objectKey) => $"{UploadPath}/{objectKey}";

    public string? ObjectKeyFromUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        var path = url.Split('?', '#')[0];
        if (!string.IsNullOrEmpty(_publicBaseUrl))
        {
            var prefix = $"{_publicBaseUrl.TrimEnd('/')}/";
            if (path.StartsWith(prefix, StringComparison.Ordinal)) return path[prefix.Length..];
        }
        var own = $"{UploadPath}/";
        if (path.StartsWith(own, StringComparison.Ordinal)) return path[own.Length..];
        return null;
    }

    public void Dispose() => _client?.Dispose();

    private sealed record IssuedUpload(string Token, DateTimeOffset ExpiresAt, string ContentType, long SizeBytes);
}
