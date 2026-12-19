using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// POST /api/listings/photo-scan: photographs of a shelf in, candidate rows out.
///
/// This endpoint creates nothing. It reads the photos, returns what it could identify, and the
/// seller then edits the rows and imports them through the ordinary bulk-import endpoints, which is
/// where the validation, the listing caps and the single transaction already live. Nothing is
/// written here, so a seller who backs out leaves no trace but the request.
///
/// The photos are multipart files read into memory and dropped with the request: no object storage,
/// no temp file of ours, no logging of image bytes.
/// </summary>
public static class ShelfScanEndpoints
{
    /// <summary>Five photos of eight megabytes, plus multipart overhead.</summary>
    public const long MaxRequestBytes = (long)ShelfScanService.MaxImages * ShelfScanService.MaxImageBytes + 1024 * 1024;

    public static IEndpointRouteBuilder MapShelfScanEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/listings").WithTags("Shelf photo").RequireAuthorization();

        group.MapPost("/photo-scan", async (HttpContext http, ShelfScanService service,
            ILoggerFactory loggers, CancellationToken ct) =>
        {
            var logger = loggers.CreateLogger("ShelfPhotoScan");

            if (http.User.FindFirstValue(ClaimTypes.NameIdentifier) is null)
                return Results.Unauthorized();

            var accountType = http.User.FindFirstValue("account_type");
            if (accountType is not ("INDIVIDUAL" or "BOOKSTORE"))
                return Results.Problem("Only individual and bookstore accounts can list books.", statusCode: 403);

            // Checked before the body is read: a caller does not get to make the server buffer
            // fifty megabytes before being told no.
            if (http.Request.ContentLength is > MaxRequestBytes)
                return Results.Problem(
                    $"Up to {ShelfScanService.MaxImages} photos of {ShelfScanService.MaxImageBytes / (1024 * 1024)} MB each.",
                    statusCode: StatusCodes.Status413PayloadTooLarge);

            if (!http.Request.HasFormContentType)
                return Results.Problem("Send the photos as a multipart form.", statusCode: 400);

            IFormCollection form;
            try
            {
                form = await http.Request.ReadFormAsync(ct);
            }
            catch (Exception exception) when (exception is InvalidDataException or BadHttpRequestException)
            {
                return Results.Problem("The photos could not be read. Send JPEG, PNG or WebP images.",
                    statusCode: 400);
            }

            var files = form.Files.Where(file => file.Length > 0).ToList();
            if (files.Count == 0)
                return Results.Problem("Choose at least one photo.", statusCode: 400);
            if (files.Count > ShelfScanService.MaxImages)
                return Results.Problem($"Up to {ShelfScanService.MaxImages} photos at a time.", statusCode: 400);

            var images = new List<VisionImage>(files.Count);
            foreach (var file in files)
            {
                if (file.Length > ShelfScanService.MaxImageBytes)
                    return Results.Problem(
                        $"Each photo has to be under {ShelfScanService.MaxImageBytes / (1024 * 1024)} MB.",
                        statusCode: 400);

                using var stream = file.OpenReadStream();
                using var buffer = new MemoryStream((int)Math.Min(file.Length, ShelfScanService.MaxImageBytes));
                await stream.CopyToAsync(buffer, ct);

                var bytes = buffer.ToArray();
                // The declared type and the file name are the client's word; the bytes are not.
                var contentType = ShelfScanService.SniffImageType(bytes);
                if (contentType is null)
                    return Results.Problem("That file is not a JPEG, PNG or WebP image.", statusCode: 400);

                images.Add(new VisionImage(contentType, bytes));
            }

            try
            {
                var response = await service.ScanAsync(images, ct);
                return Results.Ok(response);
            }
            catch (VisionNotConfiguredException)
            {
                return Results.Problem(
                    "Photo reading is not switched on for this site yet. Add the books from a sheet instead, " +
                    "and ask the site owner to set the vision API key.",
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            catch (ArgumentException exception)
            {
                return Results.Problem(exception.Message, statusCode: 400);
            }
            catch (VisionProviderException exception)
            {
                logger.LogWarning("Shelf photo scan failed: {Reason}", exception.Message);
                return Results.Problem(
                    "The photo reader did not answer. Try again, or add these books from a sheet.",
                    statusCode: StatusCodes.Status502BadGateway);
            }
        })
        .RequireAuthorization(Policies.VerifiedEmail)
        .RequireRateLimiting("shelf-scan")
        .WithName("ShelfPhotoScan");

        return app;
    }
}
