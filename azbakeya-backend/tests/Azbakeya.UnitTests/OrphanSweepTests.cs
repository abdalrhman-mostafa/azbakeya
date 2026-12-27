using Azbakeya.Infrastructure.Storage;

namespace Azbakeya.UnitTests;

/// <summary>
/// The mistake this guards against: on 2026-12-27 every cover older than a day disappeared from the
/// site. A row names the WebP copy; the original beside it is named by nothing, so the cleanup
/// treated the original as abandoned and deleted it - and a delete removes the whole stem, copy
/// included. These are the cases the job has to get right.
/// </summary>
public sealed class OrphanSweepTests
{
    private static (HashSet<string> Keys, HashSet<string> Stems) Referenced(params string[] keys)
    {
        var set = keys.ToHashSet(StringComparer.Ordinal);
        return (set, OrphanSweep.StemsOf(set));
    }

    [Fact]
    public void The_Original_Of_A_Photo_A_Row_Names_Is_Never_Deleted()
    {
        // The row holds the copy the site serves. The original the seller uploaded is its sibling.
        var (keys, stems) = Referenced("listings/01a2b1c1/e2ca4ad3.webp");

        Assert.False(OrphanSweep.MayDelete("listings/01a2b1c1/e2ca4ad3.webp", keys, stems));
        Assert.False(OrphanSweep.MayDelete("listings/01a2b1c1/e2ca4ad3.jpg", keys, stems));
    }

    [Fact]
    public void A_Row_That_Names_The_Original_Protects_The_Copy_Too()
    {
        var (keys, stems) = Referenced("listings/01a29956/933b0a4e.jpg");

        Assert.False(OrphanSweep.MayDelete("listings/01a29956/933b0a4e.jpg", keys, stems));
        Assert.False(OrphanSweep.MayDelete("listings/01a29956/933b0a4e.webp", keys, stems));
    }

    [Fact]
    public void An_Upload_Nothing_Names_Is_Still_Swept()
    {
        // A seller who closed the form before confirming leaves an object behind; that is what the
        // job exists for, and it has to keep working.
        var (keys, stems) = Referenced("listings/01a2b1c1/e2ca4ad3.webp");

        Assert.True(OrphanSweep.MayDelete("listings/01a2b1c1/be92c14c.jpg", keys, stems));
        Assert.True(OrphanSweep.MayDelete("listings/01a2b1c1/be92c14c.webp", keys, stems));
    }

    [Fact]
    public void A_Photo_In_Another_Listing_Is_Not_Protected_By_A_Neighbour()
    {
        var (keys, stems) = Referenced("listings/01a2b1c1/e2ca4ad3.webp");

        Assert.True(OrphanSweep.MayDelete("listings/01a29956/933b0a4e.webp", keys, stems));
    }

    [Fact]
    public void The_Stem_Is_The_Key_Without_Its_Extension()
    {
        Assert.Equal("listings/x/abc", OrphanSweep.StemOf("listings/x/abc.webp"));
        Assert.Equal("listings/x/abc", OrphanSweep.StemOf("listings/x/abc.JPG"));
        Assert.Equal("listings/x/abc", OrphanSweep.StemOf("listings/x/abc"));
    }
}
