using Azbakeya.Modules.Catalog;
using ClosedXML.Excel;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The .xlsx reader behind the sheet import. Every case is a sheet a seller could actually hand
/// over: the template's own headers, the Arabic headers the site's copy uses, a title row above the
/// headers, an ISBN typed as a number, and a file that is not a workbook at all.
/// </summary>
public class BulkSheetReaderTests
{
    /// <summary>A workbook built the way Excel builds one, so the reader meets real bytes.</summary>
    private static MemoryStream Sheet(Action<IXLWorksheet> fill)
    {
        using var workbook = new XLWorkbook();
        var sheet = workbook.AddWorksheet("Books");
        fill(sheet);

        var stream = new MemoryStream();
        workbook.SaveAs(stream);
        stream.Position = 0;
        return stream;
    }

    [Fact]
    public void The_Template_Headers_Are_Read_Into_Rows()
    {
        using var stream = Sheet(sheet =>
        {
            var headers = BulkSheetReader.Columns;
            for (var i = 0; i < headers.Length; i++) sheet.Cell(1, i + 1).Value = headers[i];
            sheet.Cell(2, 1).Value = "مئة عام من العزلة";
            sheet.Cell(2, 4).Value = "Good";
            sheet.Cell(2, 5).Value = 120;
            sheet.Cell(2, 6).Value = "Fiction";
            sheet.Cell(2, 12).Value = "مدينة نصر";
        });

        var read = BulkSheetReader.Read(stream);

        Assert.Null(read.SheetProblem);
        Assert.Empty(read.Missing);
        var row = Assert.Single(read.Rows);
        Assert.Equal("مئة عام من العزلة", row.Title);
        Assert.Equal("Good", row.Condition);
        Assert.Equal("120", row.Price);
        Assert.Equal("Fiction", row.Genre);
        Assert.Equal("مدينة نصر", row.District);
        // The line is the sheet's own row number, which is what the seller sees in Excel.
        Assert.Equal(2, row.Line);
    }

    [Fact]
    public void The_Arabic_Headers_Are_Read_Too()
    {
        using var stream = Sheet(sheet =>
        {
            sheet.Cell(1, 1).Value = "العنوان";
            sheet.Cell(1, 2).Value = "المؤلف";
            sheet.Cell(1, 3).Value = "حالة الكتاب";
            sheet.Cell(1, 4).Value = "السعر";
            sheet.Cell(1, 5).Value = "التصنيف";
            sheet.Cell(1, 6).Value = "المحافظة";
            sheet.Cell(1, 7).Value = "الحي";

            sheet.Cell(2, 1).Value = "الطريق إلى الملكية";
            sheet.Cell(2, 2).Value = "حسين عبد الله";
            sheet.Cell(2, 3).Value = "جيد";
            sheet.Cell(2, 4).Value = "٨٥";
            sheet.Cell(2, 5).Value = "سياسة";
            sheet.Cell(2, 6).Value = "القاهرة";
            sheet.Cell(2, 7).Value = "مدينة نصر";
        });

        var read = BulkSheetReader.Read(stream);

        var row = Assert.Single(read.Rows);
        Assert.Equal("الطريق إلى الملكية", row.Title);
        Assert.Equal("جيد", row.Condition);
        // Arabic-Indic digits reach the API as the seller typed them; its own parser normalises them.
        Assert.Equal("٨٥", row.Price);
        Assert.Equal("القاهرة", row.Governorate);
    }

    [Fact]
    public void A_Title_Row_Above_The_Headers_Does_Not_Stop_The_Read()
    {
        using var stream = Sheet(sheet =>
        {
            sheet.Cell(1, 1).Value = "كتب المكتبة — ديسمبر";
            sheet.Cell(3, 1).Value = "title";
            sheet.Cell(3, 4).Value = "condition";
            sheet.Cell(3, 5).Value = "price";
            sheet.Cell(3, 6).Value = "genre";
            sheet.Cell(3, 11).Value = "governorate";
            sheet.Cell(3, 12).Value = "district";
            sheet.Cell(4, 1).Value = "The Hobbit";
            sheet.Cell(4, 4).Value = "Like New";
            sheet.Cell(4, 5).Value = 250;
            sheet.Cell(4, 6).Value = "fantasy";
            sheet.Cell(4, 11).Value = "Giza";
            sheet.Cell(4, 12).Value = "Dokki";
        });

        var read = BulkSheetReader.Read(stream);

        var row = Assert.Single(read.Rows);
        Assert.Equal("The Hobbit", row.Title);
        Assert.Equal(4, row.Line);
    }

    [Fact]
    public void An_Isbn_Typed_As_A_Number_Stays_Thirteen_Digits()
    {
        using var stream = Sheet(sheet =>
        {
            sheet.Cell(1, 1).Value = "title";
            sheet.Cell(1, 2).Value = "isbn";
            sheet.Cell(2, 1).Value = "Palace Walk";
            sheet.Cell(2, 2).Value = 9789774167997d;
        });

        var read = BulkSheetReader.Read(stream);

        var row = Assert.Single(read.Rows);
        // Excel would print this as 9.78977E+12; the importer has to see the digits.
        Assert.Equal("9789774167997", row.Isbn);
    }

    [Fact]
    public void A_Missing_Required_Column_Is_Reported_And_Named()
    {
        using var stream = Sheet(sheet =>
        {
            sheet.Cell(1, 1).Value = "title";
            sheet.Cell(1, 2).Value = "author";
            sheet.Cell(2, 1).Value = "A book";
        });

        var read = BulkSheetReader.Read(stream);

        Assert.Contains("condition", read.Missing);
        Assert.Contains("price", read.Missing);
        Assert.Contains("genre", read.Missing);
        Assert.Contains("governorate", read.Missing);
        // The optional ones are not a problem.
        Assert.DoesNotContain("cover_url", read.Missing);
        Assert.DoesNotContain("branch", read.Missing);
        Assert.NotNull(read.SheetProblem);
    }

    [Fact]
    public void A_Column_The_Importer_Does_Not_Use_Is_Reported_Not_Guessed()
    {
        using var stream = Sheet(sheet =>
        {
            sheet.Cell(1, 1).Value = "title";
            sheet.Cell(1, 2).Value = "condition";
            sheet.Cell(1, 3).Value = "price";
            sheet.Cell(1, 4).Value = "genre";
            sheet.Cell(1, 5).Value = "governorate";
            sheet.Cell(1, 6).Value = "district";
            sheet.Cell(1, 7).Value = "notes";
            sheet.Cell(2, 1).Value = "A book";
            sheet.Cell(2, 7).Value = "signed copy";
        });

        var read = BulkSheetReader.Read(stream);

        Assert.Contains("notes", read.Ignored);
        // The row still reads: an unknown column is dropped, not turned into a field.
        Assert.Equal("A book", Assert.Single(read.Rows).Title);
    }

    [Fact]
    public void A_File_That_Is_Not_A_Workbook_Is_A_Problem_Not_A_Crash()
    {
        using var stream = new MemoryStream("title,author\nA book,Someone\n"u8.ToArray());

        var read = BulkSheetReader.Read(stream);

        Assert.Empty(read.Rows);
        Assert.NotNull(read.SheetProblem);
    }

    [Fact]
    public void An_Empty_Sheet_Is_A_Problem_Not_A_Crash()
    {
        using var stream = Sheet(_ => { });

        var read = BulkSheetReader.Read(stream);

        Assert.Empty(read.Rows);
        Assert.NotNull(read.SheetProblem);
    }
}
