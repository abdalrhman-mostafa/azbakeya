using Azbakeya.Domain.Catalog;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// A request for several books is one message inside one thread per seller, so the way that message
/// reads is the whole of what the seller gets. These pin it.
/// </summary>
public class RequestListTests
{
    private static readonly RequestList.Line[] Two =
    {
        new("نهاية امرأة", "120 EGP", "https://azbakeya.com/en/books/01a2b17f-8db7-7ae3-82cc-1584ef29b7ae"),
        new("Lancaster", null, "https://azbakeya.com/en/books/01a2b1c1-23f5-77a8-97d9-20fd2d9e5831")
    };

    [Fact]
    public void Every_Book_Is_Numbered_Named_And_Linked()
    {
        var text = RequestList.Format(Two, "en");

        Assert.Contains("A request for these books:", text);
        Assert.Contains("1. نهاية امرأة — 120 EGP", text);
        Assert.Contains("2. Lancaster", text);
        Assert.Contains("https://azbakeya.com/en/books/01a2b17f-8db7-7ae3-82cc-1584ef29b7ae", text);
        Assert.Contains("https://azbakeya.com/en/books/01a2b1c1-23f5-77a8-97d9-20fd2d9e5831", text);
        Assert.Contains("Tell me what is available and the final price.", text);
    }

    [Fact]
    public void A_Book_With_No_Price_Still_Reads_As_A_Book()
    {
        var text = RequestList.Format(new[] { Two[1] }, "en");

        Assert.Contains("1. Lancaster", text);
        Assert.DoesNotContain("—", text);
    }

    [Fact]
    public void The_Arabic_Page_Gets_An_Arabic_Message()
    {
        var text = RequestList.Format(Two, "ar");

        Assert.Contains("طلب على الكتب دي:", text);
        Assert.Contains("قولّي المتاح إيه والسعر النهائي.", text);
        Assert.DoesNotContain("A request for these books", text);
    }

    [Fact]
    public void One_Book_Is_A_Request_Too()
    {
        var text = RequestList.Format(new[] { Two[0] }, "en");

        Assert.Contains("1. نهاية امرأة", text);
        Assert.DoesNotContain("2.", text);
    }

    [Fact]
    public void The_Cap_Is_Twenty_Books()
    {
        // The endpoint takes RequestList.MaxBooks of what it is given; a stack bigger than that is
        // not a person carrying books to a shop.
        Assert.Equal(20, RequestList.MaxBooks);
    }
}
