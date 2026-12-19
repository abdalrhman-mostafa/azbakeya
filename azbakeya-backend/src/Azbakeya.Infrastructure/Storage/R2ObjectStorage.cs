using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Azbakeya.Application.Abstractions;
using Microsoft.Extensions.Configuration;

namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// Cloudflare R2 through its S3-compatible API. Uploads are presigned PUTs so the browser talks to
/// R2 directly; the API only issues the URL and verifies the object afterwards.
/// </summary>
public sealed class R2ObjectStorage : IObjectStorage, IDisposable
{
    private readonly IAmazonS3? _client;
    private readonly string _bucket = string.Empty;
    private readonly string _publicBaseUrl = string.Empty;
    private readonly TimeSpan _defaultLifetime;

    public R2ObjectStorage(IConfiguration configuration)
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
                AuthenticationRegion = section["Region"] ?? "auto"
            });
    }

    public bool IsConfigured { get; }

    public PresignedUpload CreateUploadUrl(string objectKey, string contentType, long sizeBytes, TimeSpan lifetime)
    {
        if (sizeBytes <= 0)
            throw new ArgumentOutOfRangeException(nameof(sizeBytes), "A presigned upload needs the size it is for.");

        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");
        var expires = DateTime.UtcNow.Add(lifetime <= TimeSpan.Zero ? _defaultLifetime : lifetime);

        var request = new GetPreSignedUrlRequest
        {
            BucketName = _bucket,
            Key = objectKey,
            Verb = HttpVerb.PUT,
            Expires = expires,
            ContentType = contentType
        };

        // The size ceiling. SigV4 lists every signed header in X-Amz-SignedHeaders and the bucket
        // refuses a request whose value differs, so the object that lands is exactly the size the API
        // approved. Without this the presigned URL is a blank cheque: the client's claim is checked
        // at presign and again at confirm, and a client that never confirms never uploads less.
        request.Headers.ContentLength = sizeBytes;

        var url = client.GetPreSignedURL(request);

        return new PresignedUpload(url, objectKey, new DateTimeOffset(expires, TimeSpan.Zero));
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

    public async Task DeleteAsync(string objectKey, CancellationToken ct)
    {
        var client = _client ?? throw new InvalidOperationException("Object storage is not configured.");
        await client.DeleteObjectAsync(new DeleteObjectRequest { BucketName = _bucket, Key = objectKey }, ct);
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

    public string PublicUrl(string objectKey) =>
        string.IsNullOrEmpty(_publicBaseUrl) ? objectKey : $"{_publicBaseUrl}/{objectKey}";

    public void Dispose() => _client?.Dispose();
}
