using System.Security.Claims;
using System.Text;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Modules.Catalog;

public sealed record BulkRowsRequest(IReadOnlyList<BulkRow>? Rows);

/// <summary>The ISBNs a sheet still needs a cover and a publisher for.</summary>
public sealed record BulkCoverRequest(IReadOnlyList<string>? Isbns);

/// <summary>
/// The sheet import, in four calls:
///
///   GET  /api/listings/bulk/template   the CSV the seller fills in, with the exact headers
///   POST /api/listings/bulk/sheet      an .xlsx file read into the same rows the browser produces
///   POST /api/listings/bulk/preview    per-row verdicts, nothing written
///   POST /api/listings/bulk/commit     one transaction, or nothing at all
///
/// A CSV is parsed in the browser, so it is uploaded once (as rows) and never stored; that is why
/// the preview and the commit take rows rather than a file. An .xlsx is a zip of XML that no
/// browser parser on this site can read, so that one file is sent here, read, and forgotten: what
/// comes back is the same rows, and the preview and commit that follow are the same two calls.
/// </summary>
public static class BulkImportEndpoints
{
    /// <summary>
    /// The template's header row. The order is the contract with the browser parser, and the same
    /// names are what the preview reports back.
    /// </summary>
    public static readonly string[] TemplateHeaders =
    {
        "title", "author", "publisher", "condition", "price", "genre", "isbn", "copies",
        "page_count", "cover_url", "governorate", "district", "language", "branch"
    };

    public static IEndpointRouteBuilder MapBulkImportEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/listings/bulk").WithTags("Bulk import")
            .RequireAuthorization(Policies.VerifiedEmail);

        group.MapGet("/template", () =>
        {
            var csv = new StringBuilder();
            csv.Append(string.Join(",", TemplateHeaders)).Append("\r\n");
            csv.Append("مئة عام من العزلة,Márquez,دار التنوير,Good,120,Fiction,9789953891231,1,417,,")
               .Append("القاهرة,مدينة نصر,ar,\r\n");
            csv.Append("\"The Hobbit, or There and Back Again\",Tolkien,Allen & Unwin,Like New,250,fantasy,9780261102217,2,310,,")
               .Append("Giza,Dokki,en,\r\n");

            // A BOM so Excel opens the Arabic in the right encoding instead of mojibake.
            var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(csv.ToString())).ToArray();

            return Results.File(bytes, "text/csv; charset=utf-8", "azbakeya-listings-template.csv");
        }).WithName("BulkTemplate");

        // The .xlsx a seller actually has open in Excel. The bytes are read by the server, which is
        // the only side that can open a zip of XML, and the answer is the same row list the
        // browser's CSV reader builds: everything after this call is the path a CSV already takes.
        group.MapPost("/sheet", async (HttpContext http, ILoggerFactory loggers, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } _) return Results.Unauthorized();
            var accountType = http.User.FindFirstValue("account_type");
            if (!AccountRoles.CanSell(accountType))
                return Results.Problem("This account cannot list books.", statusCode: 403);

            // Refused before the body is buffered: a caller does not get to make the server read a
            // hundred megabytes before being told the file is too big.
            if (http.Request.ContentLength is > BulkSheetReader.MaxBytes + 1024 * 1024)
                return Results.Problem(
                    $"The sheet has to be under {BulkSheetReader.MaxBytes / (1024 * 1024)} MB.",
                    statusCode: StatusCodes.Status413PayloadTooLarge);

            if (!http.Request.HasFormContentType)
                return Results.Problem("Send the sheet as a multipart form.", statusCode: 400);

            IFormCollection form;
            try
            {
                form = await http.Request.ReadFormAsync(ct);
            }
            catch (Exception exception) when (exception is InvalidDataException or BadHttpRequestException)
            {
                return Results.Problem("The sheet could not be read. Send an .xlsx file.", statusCode: 400);
            }

            var file = form.Files.FirstOrDefault(candidate => candidate.Length > 0);
            if (file is null) return Results.Problem("Choose an .xlsx file.", statusCode: 400);
            if (file.Length > BulkSheetReader.MaxBytes)
                return Results.Problem(
                    $"The sheet has to be under {BulkSheetReader.MaxBytes / (1024 * 1024)} MB.",
                    statusCode: StatusCodes.Status413PayloadTooLarge);

            using var stream = file.OpenReadStream();
            using var buffer = new MemoryStream((int)Math.Min(file.Length, BulkSheetReader.MaxBytes));
            await stream.CopyToAsync(buffer, ct);
            buffer.Position = 0;

            var read = BulkSheetReader.Read(buffer);
            loggers.CreateLogger("BulkSheet")
                .LogInformation("Read {Rows} rows from an uploaded sheet for {User}; ignored {Ignored} columns.",
                    read.Rows.Count, CurrentUserId(http), read.Ignored.Count);

            return Results.Ok(new
            {
                rows = read.Rows,
                ignored = read.Ignored,
                missing = read.Missing,
                sheetProblem = read.SheetProblem
            });
        }).WithName("BulkSheet");

        // The covers for a sheet, looked up here rather than one ISBN at a time from the browser:
        // the same Google Books and Open Library lookup the site's /isbn route uses, cached for a
        // week, a few in flight at a time. The page asks in batches and can show its progress; an
        // ISBN neither source knows comes back with nulls and the sheet's own cell stays as it was.
        group.MapPost("/covers", async (BulkCoverRequest request, HttpContext http,
            IsbnCoverLookup lookup, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } _) return Results.Unauthorized();
            var accountType = http.User.FindFirstValue("account_type");
            if (!AccountRoles.CanSell(accountType))
                return Results.Problem("This account cannot list books.", statusCode: 403);

            var asked = (request.Isbns ?? Array.Empty<string>())
                .Select(IsbnCoverLookup.CleanIsbn)
                .Where(isbn => isbn is not null)
                .Select(isbn => isbn!)
                .Distinct(StringComparer.Ordinal)
                .ToList();

            if (asked.Count == 0) return Results.Ok(new { items = Array.Empty<IsbnCover>() });
            if (asked.Count > IsbnCoverLookup.MaxPerRequest)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["isbns"] = new[] { $"Ask about up to {IsbnCoverLookup.MaxPerRequest} ISBNs at a time." }
                });

            return Results.Ok(new { items = await lookup.LookupAsync(asked, ct) });
        }).RequireRateLimiting("isbn-lookup").WithName("BulkCovers");

        group.MapPost("/preview", async (BulkRowsRequest request, HttpContext http,
            BulkImportService service, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } sellerId) return Results.Unauthorized();
            var accountType = http.User.FindFirstValue("account_type");
            if (!AccountRoles.CanSell(accountType))
                return Results.Problem("This account cannot list books.", statusCode: 403);

            var rows = request.Rows ?? Array.Empty<BulkRow>();
            if (rows.Count > BulkImportService.MaxRows)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["rows"] = new[] { $"One sheet can hold {BulkImportService.MaxRows} rows. This one has {rows.Count}." }
                });

            var report = await service.ValidateAsync(sellerId, accountType, rows, ct);
            return Results.Ok(report);
        }).WithName("BulkPreview");

        group.MapPost("/commit", async (BulkRowsRequest request, HttpContext http,
            BulkImportService service, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } sellerId) return Results.Unauthorized();
            var accountType = http.User.FindFirstValue("account_type");
            if (!AccountRoles.CanSell(accountType))
                return Results.Problem("This account cannot list books.", statusCode: 403);

            var rows = request.Rows ?? Array.Empty<BulkRow>();
            if (rows.Count > BulkImportService.MaxRows)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["rows"] = new[] { $"One sheet can hold {BulkImportService.MaxRows} rows. This one has {rows.Count}." }
                });

            var (report, committed) = await service.CommitAsync(sellerId, accountType, rows, ct);
            if (committed is null)
            {
                // 409 for a capacity refusal, 400 for rows that do not pass. Either way nothing was
                // written, and the same per-row report comes back so the page can show why.
                var status = report.Capacity.Exceeded ? StatusCodes.Status409Conflict : StatusCodes.Status400BadRequest;
                return Results.Json(new { report }, statusCode: status);
            }

            return Results.Ok(new { jobId = committed.JobId, created = committed.Created, report });
        }).WithName("BulkCommit");

        return app;
    }

    private static Guid? CurrentUserId(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
