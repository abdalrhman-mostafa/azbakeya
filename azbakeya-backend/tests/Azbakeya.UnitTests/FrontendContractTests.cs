using System;
using System.IO;
using System.Linq;
using Azbakeya.Domain.Catalog;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The frontend does not show the database's spelling of a value: it translates each one through a
/// table in <c>azbakeya-frontend/src/lib/live.ts</c> and shows the word that table names. A value
/// added to an enum here without an entry there used to render a blank badge, and a listing status
/// without an entry rendered as "Active" - a hidden or sold book looking available. These tests
/// make the two lists fail together instead.
/// </summary>
public class FrontendContractTests
{
    private static string LiveTs()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !Directory.Exists(Path.Combine(directory.FullName, "azbakeya-frontend")))
        {
            directory = directory.Parent;
        }

        Assert.True(directory is not null, "could not find azbakeya-frontend above the test binary");
        var path = Path.Combine(directory!.FullName, "azbakeya-frontend", "src", "lib", "live.ts");
        Assert.True(File.Exists(path), $"could not read {path}");
        return File.ReadAllText(path);
    }

    /// <summary>The keys of one translation table, read out of live.ts.</summary>
    private static string[] TableKeys(string name)
    {
        var source = LiveTs();
        var start = source.IndexOf($"const {name}", StringComparison.Ordinal);
        Assert.True(start >= 0, $"live.ts has no table named {name}");
        var open = source.IndexOf('{', start);
        var close = source.IndexOf("};", open, StringComparison.Ordinal);
        Assert.True(open >= 0 && close > open, $"could not read the body of {name} in live.ts");

        return source[open..close]
            .Split('\n')
            .Select(line => line.Trim())
            .Where(line => line.Contains(':'))
            .Select(line => line.Split(':')[0].Trim().Trim('"'))
            .Where(key => key.Length > 0 && !key.StartsWith("//", StringComparison.Ordinal))
            .ToArray();
    }

    private static void Covered(string table, string[] wireValues)
    {
        var keys = TableKeys(table);
        var missing = wireValues.Where(value => !keys.Contains(value)).ToArray();
        Assert.True(
            missing.Length == 0,
            $"{table} in azbakeya-frontend/src/lib/live.ts has no entry for: {string.Join(", ", missing)}. " +
            "Add the value there and to src/lib/i18n/words.ts, or the page renders nothing for it.");
    }

    [Fact]
    public void Every_listing_status_has_a_frontend_entry() =>
        Covered("STATUSES", Enum.GetNames<ListingStatus>());

    [Fact]
    public void Every_condition_has_a_frontend_entry() =>
        Covered("CONDITIONS", Enum.GetNames<ListingCondition>());

    [Fact]
    public void Every_listing_type_has_a_frontend_entry() =>
        Covered("TYPES", Enum.GetNames<ListingType>());

    [Fact]
    public void Every_seller_type_has_a_frontend_entry() =>
        Covered("SELLER_TYPES", Enum.GetNames<SellerType>());
}
