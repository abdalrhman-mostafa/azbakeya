using System.Globalization;
using ClosedXML.Excel;

namespace Azbakeya.Modules.Catalog;

/// <summary>What one uploaded sheet turned into: rows for the preview, and what the sheet was missing.</summary>
public sealed record BulkSheetRead(
    IReadOnlyList<BulkRow> Rows,
    IReadOnlyList<string> Ignored,
    IReadOnlyList<string> Missing,
    /// <summary>A problem with the file as a whole, when there is one: empty, no header, too many rows.</summary>
    string? SheetProblem);

/// <summary>
/// Reads an .xlsx sheet into the same <see cref="BulkRow"/> list the browser's CSV reader produces,
/// so the preview, the commit and the validation are one code path whatever the file was.
///
/// The header names are the template's own, in either language: an Arabic sheet exported from
/// Excel has "العنوان" where the template has "title", and both are read. A column the importer does
/// not know is reported back rather than guessed at, so a seller can see that their "notes" column
/// did nothing.
///
/// Cells are read as the person typed them. A number cell that is a whole number is printed without
/// a decimal point, which is what keeps an ISBN typed as a number from arriving as 9.78995E+12; a
/// date cell is printed as a date. Everything else is the cell's text, trimmed.
/// </summary>
public static class BulkSheetReader
{
    /// <summary>A sheet bigger than this is not a sheet a person filled in; it is an export.</summary>
    public const long MaxBytes = 4 * 1024 * 1024;

    /// <summary>How many rows are read before the reader stops and says the sheet is too big.</summary>
    public const int MaxReadRows = 2000;

    /// <summary>The columns the importer reads, in the template's order.</summary>
    public static readonly string[] Columns =
    {
        "title", "author", "publisher", "condition", "price", "genre", "isbn", "copies",
        "page_count", "cover_url", "governorate", "district", "language", "branch"
    };

    /// <summary>A column a sheet may leave out; the rest are what a row cannot be built without.</summary>
    private static readonly HashSet<string> OptionalColumns = new(StringComparer.Ordinal)
    {
        "cover_url", "branch", "language", "page_count"
    };

    /// <summary>
    /// The Arabic header names a sheet may carry, mapped onto the columns the importer reads. These
    /// are the same aliases the browser's CSV reader uses (azbakeya-frontend/src/lib/csv.ts): one
    /// sheet, one set of names, whichever way it was saved.
    /// </summary>
    private static readonly Dictionary<string, string> Aliases = new(StringComparer.Ordinal)
    {
        ["العنوان"] = "title",
        ["المؤلف"] = "author",
        ["الناشر"] = "publisher",
        ["حالة الكتاب"] = "condition",
        ["السعر"] = "price",
        ["التصنيف"] = "genre",
        ["ردمك"] = "isbn",
        ["عدد النسخ"] = "copies",
        ["عدد الصفحات"] = "page_count",
        ["رابط الغلاف"] = "cover_url",
        ["المحافظة"] = "governorate",
        ["الحي"] = "district",
        ["اللغة"] = "language",
        ["الفرع"] = "branch"
    };

    public static BulkSheetRead Read(Stream stream)
    {
        XLWorkbook workbook;
        try
        {
            workbook = new XLWorkbook(stream);
        }
        catch (Exception)
        {
            // Not a workbook, or one Excel itself would refuse to open. The page says which file it
            // was, so a seller can re-save it.
            return Empty("This file could not be read as an .xlsx sheet. Save it from Excel as .xlsx or .csv and try again.");
        }

        using (workbook)
        {
            var sheet = workbook.Worksheets.FirstOrDefault();
            if (sheet is null) return Empty("The workbook has no sheets in it.");

            var used = sheet.RangeUsed();
            if (used is null) return Empty("The sheet is empty.");

            var firstRow = used.FirstRow().RowNumber();
            var lastRow = used.LastRow().RowNumber();

            // The header is the first row that names the columns - "title", "العنوان" - rather than
            // the first row with anything in it: a sheet with a title row above the headers is a
            // sheet a person made, and reading the title as the header turned every cell into a
            // blank and the real header into a book. When no row names a column, the first row with
            // text is treated as the header anyway, so the answer says which columns are missing.
            var headerRow = 0;
            for (var row = firstRow; row <= lastRow; row++)
            {
                if (RowNamesColumns(sheet, row, used)) { headerRow = row; break; }
            }
            if (headerRow == 0)
            {
                for (var row = firstRow; row <= lastRow; row++)
                {
                    if (RowHasText(sheet, row, used)) { headerRow = row; break; }
                }
            }
            if (headerRow == 0) return Empty("The sheet has no header row.");

            var index = new Dictionary<string, int>(StringComparer.Ordinal);
            var ignored = new List<string>();
            var lastColumn = used.LastColumn().ColumnNumber();

            for (var column = used.FirstColumn().ColumnNumber(); column <= lastColumn; column++)
            {
                var header = CellText(sheet.Cell(headerRow, column)).Trim().ToLowerInvariant();
                if (header.Length == 0) continue;

                var name = Aliases.TryGetValue(header, out var alias) ? alias : header;
                if (!Columns.Contains(name))
                {
                    ignored.Add(header);
                    continue;
                }
                // The first column of a name wins, as it does in the browser's reader.
                index.TryAdd(name, column);
            }

            var missing = Columns
                .Where(column => !OptionalColumns.Contains(column) && !index.ContainsKey(column))
                .ToList();

            var rows = new List<BulkRow>();
            var sheetProblem = (string?)null;

            for (var row = headerRow + 1; row <= lastRow; row++)
            {
                if (!RowHasText(sheet, row, used)) continue;

                if (rows.Count >= MaxReadRows)
                {
                    sheetProblem = $"The sheet has more than {MaxReadRows} rows. Split it into smaller sheets.";
                    break;
                }

                rows.Add(new BulkRow(
                    row,
                    Cell(sheet, index, row, "title"),
                    Cell(sheet, index, row, "author"),
                    Cell(sheet, index, row, "publisher"),
                    Cell(sheet, index, row, "condition"),
                    Cell(sheet, index, row, "price"),
                    Cell(sheet, index, row, "genre"),
                    Cell(sheet, index, row, "isbn"),
                    Cell(sheet, index, row, "copies"),
                    Cell(sheet, index, row, "page_count"),
                    Cell(sheet, index, row, "cover_url"),
                    Cell(sheet, index, row, "governorate"),
                    Cell(sheet, index, row, "district"),
                    Cell(sheet, index, row, "language"),
                    Cell(sheet, index, row, "branch")));
            }

            if (missing.Count > 0)
                sheetProblem ??= $"The sheet is missing these columns: {string.Join(", ", missing)}.";

            return new BulkSheetRead(rows, ignored, missing, sheetProblem);
        }
    }

    private static BulkSheetRead Empty(string problem) =>
        new(Array.Empty<BulkRow>(), Array.Empty<string>(), Array.Empty<string>(), problem);

    /// <summary>Whether any cell in this row is one of the names the importer knows, in either language.</summary>
    private static bool RowNamesColumns(IXLWorksheet sheet, int row, IXLRange used)
    {
        for (var column = used.FirstColumn().ColumnNumber(); column <= used.LastColumn().ColumnNumber(); column++)
        {
            var text = CellText(sheet.Cell(row, column)).Trim().ToLowerInvariant();
            if (text.Length == 0) continue;
            if (Columns.Contains(text) || Aliases.ContainsKey(text)) return true;
        }
        return false;
    }

    private static bool RowHasText(IXLWorksheet sheet, int row, IXLRange used)
    {
        for (var column = used.FirstColumn().ColumnNumber(); column <= used.LastColumn().ColumnNumber(); column++)
        {
            if (CellText(sheet.Cell(row, column)).Trim().Length > 0) return true;
        }
        return false;
    }

    private static string Cell(IXLWorksheet sheet, Dictionary<string, int> index, int row, string name) =>
        index.TryGetValue(name, out var column) ? CellText(sheet.Cell(row, column)).Trim() : string.Empty;

    /// <summary>
    /// One cell as the person typed it. A whole number loses its decimal point, so an ISBN typed as
    /// a number stays thirteen digits instead of becoming 9.78995E+12; a date is printed as a date.
    /// </summary>
    private static string CellText(IXLCell cell)
    {
        // An empty cell is empty, not an error: ClosedXML throws when asked for the text of a blank
        // cell, which turned a sheet with a gap in it into a 500.
        if (cell.IsEmpty()) return string.Empty;

        return cell.DataType switch
        {
            XLDataType.Number => Number(cell.GetDouble()),
            XLDataType.DateTime => cell.GetDateTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            XLDataType.TimeSpan => cell.GetTimeSpan().ToString(),
            XLDataType.Boolean => cell.GetBoolean() ? "true" : "false",
            XLDataType.Text => cell.GetString(),
            _ => string.Empty
        };
    }

    private static string Number(double value) =>
        Math.Abs(value % 1) < double.Epsilon
            ? value.ToString("0", CultureInfo.InvariantCulture)
            : value.ToString("0.##", CultureInfo.InvariantCulture);
}
