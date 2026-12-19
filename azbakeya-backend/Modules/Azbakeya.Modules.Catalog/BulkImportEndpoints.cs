using System.Security.Claims;
using System.Text;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Catalog;

public sealed record BulkRowsRequest(IReadOnlyList<BulkRow>? Rows);

/// <summary>
/// The sheet import, in three calls:
///
///   GET  /api/listings/bulk/template   the CSV the seller fills in, with the exact headers
///   POST /api/listings/bulk/preview    per-row verdicts, nothing written
///   POST /api/listings/bulk/commit     one transaction, or nothing at all
///
/// The file is parsed in the browser, so it is uploaded once (as rows) and never stored. That is
/// why the request body is rows and not a multipart file.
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

        group.MapPost("/preview", async (BulkRowsRequest request, HttpContext http,
            BulkImportService service, CancellationToken ct) =>
        {
            if (CurrentUserId(http) is not { } sellerId) return Results.Unauthorized();
            var accountType = http.User.FindFirstValue("account_type");
            if (accountType is not ("INDIVIDUAL" or "BOOKSTORE"))
                return Results.Problem("Only individual and bookstore accounts can list books.", statusCode: 403);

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
            if (accountType is not ("INDIVIDUAL" or "BOOKSTORE"))
                return Results.Problem("Only individual and bookstore accounts can list books.", statusCode: 403);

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
