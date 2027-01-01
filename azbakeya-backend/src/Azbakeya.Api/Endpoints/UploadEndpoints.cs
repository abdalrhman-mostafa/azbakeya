using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Storage;

namespace Azbakeya.Api.Endpoints;

/// <summary>
/// The two routes that carry a photo between the browser and the bucket when object storage is
/// configured: a PUT the browser makes with the token from the presign route, and a GET that serves
/// the stored bytes back.
///
/// The PUT is on this API rather than on the bucket because the site's Content-Security-Policy is
/// <c>connect-src 'self'</c>. A presigned S3 URL is a different origin, so the browser blocked every
/// upload before it left the page and the sell form published listings with no photos. The route is
/// authorised by the one-time token in the URL, the same way a presigned URL is, so it carries no
/// session and is exempt from the CSRF check that the rest of the API needs.
///
/// Both routes exist only when the API is using <see cref="S3ObjectStorage"/> (see Program.cs);
/// Development keeps its own disk-backed pair in <c>DevUploadEndpoints</c>.
/// </summary>
public static class UploadEndpoints
{
    public static IEndpointRouteBuilder MapUploadEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPut($"{S3ObjectStorage.UploadPath}/{{**key}}", async (
            string key, HttpRequest request, IObjectStorage storage, CancellationToken ct) =>
        {
            if (storage is not S3ObjectStorage remote) return Results.NotFound();

            if (!remote.TryAuthorizeUpload(key, request.Query["token"], out var contentType, out var declaredBytes))
                return Results.Problem("This upload link is not valid any more. Add the photo again.",
                    statusCode: StatusCodes.Status403Forbidden);

            // The body is held to the size the presign approved, exactly as the content-length in a
            // presigned signature held it, so a client cannot store more than it declared.
            var buffer = new MemoryStream();
            var chunk = new byte[81920];
            int read;
            while ((read = await request.Body.ReadAsync(chunk, ct)) > 0)
            {
                if (buffer.Length + read > declaredBytes)
                    return Results.Problem(
                        "That image is larger than the size it was registered with. Add the photo again.",
                        statusCode: StatusCodes.Status413PayloadTooLarge);

                await buffer.WriteAsync(chunk.AsMemory(0, read), ct);
            }

            if (buffer.Length == 0)
                return Results.BadRequest(new { title = "The upload was empty." });

            // A phone photo carries where it was taken. The bytes are cleaned here, before they are
            // stored, so the object the site serves never held the metadata in the first place.
            var cleaned = ImageMetadata.Strip(buffer.ToArray(), contentType);
            await remote.WriteAsync(key, contentType, cleaned.Length, new MemoryStream(cleaned), ct);

            // The copy the site serves: 800px wide WebP, a tenth of the bytes of the original. The
            // original stays in the bucket beside it, so nothing is lost and a later change of size
            // can be re-made without asking the seller for the photograph again. A file that cannot
            // be decoded is simply served as it arrived, which is what happened before this existed.
            var master = await PhotoMaster.TryBuildAsync(cleaned, ct);
            if (master is not null)
            {
                await remote.WriteAsync(
                    PhotoMaster.KeyFor(key), PhotoMaster.ContentType, master.Length,
                    new MemoryStream(master), ct);
            }

            return Results.NoContent();
        }).AllowAnonymous().WithName("UploadPhoto");

        app.MapGet($"{S3ObjectStorage.UploadPath}/{{**key}}", async (
            string key, int? w, HttpResponse response, IObjectStorage storage, CancellationToken ct) =>
        {
            if (storage is not S3ObjectStorage remote) return Results.NotFound();

            // Only the keys this route exists for. The bucket also holds the nightly database
            // dump, and a route that serves any key in it hands the whole database to anyone who
            // can find the name: no session, no signature, just a GET. 404 rather than 403, so the
            // answer does not even confirm that something else is there.
            if (!ServedKeys.IsPhoto(key)) return Results.NotFound();

            if (await remote.OpenReadAsync(key, ct) is not { } found) return Results.NotFound();

            // Only the widths a page draws: 160 in a row, 200 on a card, 400 on a listing page.
            // Any other number is refused rather than rendered, so nothing can fill the render
            // cache with sizes no page asks for.
            if (w is int width && !PhotoMaster.Widths.Contains(width))
                return Results.BadRequest(new { title = "That width is not one the site draws." });

            // A key's bytes never change (a new upload gets a new key), so the browser may keep them
            // for as long as it likes: a cover that comes back from the cache is a cover the phone
            // does not download again on the next page.
            response.Headers.CacheControl = "public, max-age=31536000, immutable";
            // Never let a browser second-guess the type: an HTML file served as an image is then
            // an image that fails to load, not a page that runs.
            response.Headers["X-Content-Type-Options"] = "nosniff";
            if (w is int asked)
            {
                // The master is 800px wide and a card draws 200, so a card used to download four
                // times the pixels it shows. This renders it once and keeps the bytes.
                byte[] master;
                await using (found.Stream)
                using (var buffer = new MemoryStream())
                {
                    await found.Stream.CopyToAsync(buffer, ct);
                    master = buffer.ToArray();
                }

                if (await PhotoMaster.RenderAsync(key, asked, master, ct) is { } smaller)
                    return Results.Bytes(smaller, PhotoMaster.ContentType);

                // A render that could not be made is not an error: the master is what the site
                // served before a card could ask for its own size.
                if (!IsAllowedInlineImage(found.ContentType))
                    response.Headers.ContentDisposition = "attachment";
                return Results.Bytes(master, found.ContentType);
            }

            // Defense-in-depth: if an object in the bucket is ever not an allowed raster image,
            // force download instead of inline rendering.
            if (!IsAllowedInlineImage(found.ContentType))
                response.Headers.ContentDisposition = "attachment";
            return Results.Stream(found.Stream, found.ContentType);
        }).AllowAnonymous().WithName("ReadUploadedPhoto");

        return app;
    }

    private static bool IsAllowedInlineImage(string? contentType) =>
        contentType is not null &&
        (contentType.Equals("image/jpeg", StringComparison.OrdinalIgnoreCase)
         || contentType.Equals("image/jpg", StringComparison.OrdinalIgnoreCase)
         || contentType.Equals("image/png", StringComparison.OrdinalIgnoreCase)
         || contentType.Equals("image/webp", StringComparison.OrdinalIgnoreCase));
}
