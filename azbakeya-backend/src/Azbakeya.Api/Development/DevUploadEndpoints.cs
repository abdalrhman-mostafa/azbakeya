using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Storage;

namespace Azbakeya.Api.Development;

/// <summary>
/// The two routes that stand in for S3 in Development: a PUT the browser makes with the
/// token from the presign route, and a GET that serves the stored bytes back.
///
/// They are mapped only in Development and only when the API is using <see cref="LocalObjectStorage"/>
/// (see Program.cs), so a deployment with S3 configured never has a writable upload route. The PUT
/// carries no session: it is the same shape as a presigned S3 URL, and the one-time token is what
/// authorises it.
/// </summary>
public static class DevUploadEndpoints
{
    public static IEndpointRouteBuilder MapDevUploadEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPut($"{LocalObjectStorage.UploadPath}/{{**key}}", async (
            string key, HttpRequest request, IObjectStorage storage, CancellationToken ct) =>
        {
            if (storage is not LocalObjectStorage local) return Results.NotFound();

            if (!local.TryAuthorize(key, request.Query["token"], out var contentType, out var declaredBytes))
                return Results.Problem("This upload link is not valid any more. Add the photo again.",
                    statusCode: StatusCodes.Status403Forbidden);

            var path = local.PathFor(key);
            if (path is null) return Results.BadRequest(new { title = "Unknown upload key." });

            Directory.CreateDirectory(Path.GetDirectoryName(path)!);

            long written = 0;
            try
            {
                await using var target = File.Create(path);
                var buffer = new byte[81920];
                int read;
                while ((read = await request.Body.ReadAsync(buffer, ct)) > 0)
                {
                    written += read;
                    if (written > local.MaxBytes)
                    {
                        await target.DisposeAsync();
                        File.Delete(path);
                        return Results.Problem("That image is too large.", statusCode: StatusCodes.Status413PayloadTooLarge);
                    }
                    // The URL was minted for one exact size, the way S3 checks the content-length in
                    // the signature. A file bigger than the one the presign approved is refused.
                    if (written > declaredBytes)
                    {
                        await target.DisposeAsync();
                        File.Delete(path);
                        return Results.Problem(
                            "That image is larger than the size it was registered with. Add the photo again.",
                            statusCode: StatusCodes.Status413PayloadTooLarge);
                    }
                    await target.WriteAsync(buffer.AsMemory(0, read), ct);
                }
            }
            catch
            {
                if (File.Exists(path)) File.Delete(path);
                throw;
            }

            if (written == 0)
            {
                File.Delete(path);
                return Results.BadRequest(new { title = "The upload was empty." });
            }

            return Results.NoContent();
        }).AllowAnonymous().WithName("DevUploadPhoto");

        app.MapGet($"{LocalObjectStorage.UploadPath}/{{**key}}", async (string key, int? w,
            HttpResponse response, IObjectStorage storage, CancellationToken ct) =>
        {
            if (storage is not LocalObjectStorage local) return Results.NotFound();

            // The same rule the deployed route keeps: this one stands in for it, so a key it would
            // refuse is refused here too rather than being a hole that only exists in Development.
            if (!ServedKeys.IsPhoto(key)) return Results.NotFound();

            var path = local.PathFor(key);
            var contentType = LocalObjectStorage.ContentTypeFor(key);
            if (path is null || contentType is null || !File.Exists(path)) return Results.NotFound();

            // The bytes never change for a key (a new upload gets a new key), so the browser may keep
            // them; the sell form shows the photo immediately after the confirm step.
            response.Headers.CacheControl = "public, max-age=300";

            // The same widths the deployed route renders, so a card draws the same bytes on a
            // developer's machine as it does on the site.
            if (w is int asked)
            {
                if (!PhotoMaster.Widths.Contains(asked))
                    return Results.BadRequest(new { title = "That width is not one the site draws." });

                var master = await File.ReadAllBytesAsync(path, ct);
                if (await PhotoMaster.RenderAsync(key, asked, master, ct) is { } smaller)
                    return Results.Bytes(smaller, PhotoMaster.ContentType);
                return Results.File(path, contentType);
            }

            return Results.File(path, contentType);
        }).AllowAnonymous().WithName("DevReadPhoto");

        return app;
    }
}
