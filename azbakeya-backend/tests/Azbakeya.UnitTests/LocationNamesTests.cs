using Azbakeya.Modules.Catalog;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// A place name a person types has to match the name in the database even when the two are written
/// differently: the seed keeps the administrative prefix ("قسم عابدين") and a seller or a sheet
/// writes the plain name ("عابدين"), and Arabic lets the same word be spelled more than one way.
/// The shipped bulk template failed on exactly this: "القاهرة" with "مدينة نصر" was rejected.
/// </summary>
public sealed class LocationNamesTests
{
    [Theory]
    [InlineData("قسم عابدين", "عابدين")]
    [InlineData("عابدين", "قسم عابدين")]
    [InlineData("القاهرة", "القاهره")]
    [InlineData("الجيزة", "الجيزه")]
    [InlineData("قسم  الدقي", "قسم الدقي")]
    [InlineData("قـــسم الدقي", "قسم الدقي")]
    [InlineData("القاهرة", "القاهرة ")]
    public void The_same_name_written_differently_matches(string typed, string stored)
    {
        Assert.True(LocationNames.Matches(typed, stored), $"{typed} should match {stored}");
    }

    [Fact]
    public void A_district_typed_without_its_prefix_finds_the_stored_one()
    {
        var stored = new[] { new Place("قسم أول مدينة نصر"), new Place("قسم ثان مدينة نصر"), new Place("قسم الدقي") };

        var found = LocationNames.Find("مدينة نصر", stored, place => place.Name);

        Assert.NotNull(found);
        Assert.Equal("قسم أول مدينة نصر", found!.Name);
    }

    [Fact]
    public void An_exact_name_wins_over_one_that_merely_contains_it()
    {
        var stored = new[] { new Place("قسم أول مدينة نصر"), new Place("مدينة نصر") };

        var found = LocationNames.Find("مدينة نصر", stored, place => place.Name);

        Assert.Equal("مدينة نصر", found!.Name);
    }

    [Fact]
    public void A_name_that_is_not_there_is_not_matched()
    {
        var stored = new[] { new Place("قسم الدقي") };

        Assert.Null(LocationNames.Find("الإسكندرية", stored, place => place.Name));
    }

    private sealed record Place(string Name);
}
