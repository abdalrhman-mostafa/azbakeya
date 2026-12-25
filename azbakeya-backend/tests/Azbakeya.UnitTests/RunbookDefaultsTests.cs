using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// RUN.md tells an operator which settings are optional "with the defaults the code uses", and a
/// default that drifts from the code is worse than no table: someone reads a number, trusts it, and
/// the API runs with another one. The table is the only place those defaults are written down, so
/// this test holds it to the code rather than repeating the numbers in a second list.
/// </summary>
public class RunbookDefaultsTests
{
    private static string RepoRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null &&
               !(File.Exists(Path.Combine(directory.FullName, "RUN.md")) &&
                 Directory.Exists(Path.Combine(directory.FullName, "azbakeya-backend"))))
        {
            directory = directory.Parent;
        }

        Assert.True(directory is not null, "could not find the repository root above the test binary");
        return directory!.FullName;
    }

    /// <summary>The rows of RUN.md's "Optional, with the defaults the code uses" table, as key and default.</summary>
    private static List<(string Key, string Default)> DocumentedDefaults()
    {
        var path = Path.Combine(RepoRoot(), "RUN.md");
        Assert.True(File.Exists(path), $"could not read {path}");
        var lines = File.ReadAllLines(path);

        var start = Array.FindIndex(lines, l => l.StartsWith("### Optional, with the defaults the code uses", StringComparison.Ordinal));
        Assert.True(start >= 0, "RUN.md no longer has the 'Optional, with the defaults the code uses' section this test reads");

        var rows = new List<(string, string)>();
        for (var i = start + 1; i < lines.Length && !lines[i].StartsWith("###", StringComparison.Ordinal) &&
             !lines[i].StartsWith("## ", StringComparison.Ordinal); i++)
        {
            var cells = lines[i].Split('|', StringSplitOptions.TrimEntries);
            if (cells.Length < 4) continue;
            var key = cells[1].Trim('`');
            var value = cells[2].Trim('`');
            if (key.Length == 0 || key.StartsWith("---", StringComparison.Ordinal) || key == "Variable") continue;
            rows.Add((key, value));
        }

        Assert.True(rows.Count >= 8, $"read only {rows.Count} rows from RUN.md's defaults table");
        return rows;
    }

    private static JsonElement? AppsettingsValue(string configPath)
    {
        var path = Path.Combine(RepoRoot(), "azbakeya-backend", "src", "Azbakeya.Api", "appsettings.json");
        Assert.True(File.Exists(path), $"could not read {path}");
        using var document = JsonDocument.Parse(File.ReadAllText(path),
            new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });

        var node = document.RootElement;
        foreach (var part in configPath.Split(':'))
        {
            if (node.ValueKind != JsonValueKind.Object || !node.TryGetProperty(part, out var next)) return null;
            node = next;
        }

        return node.Clone();
    }

    /// <summary>The literal the code falls back to for a setting it reads with <c>GetValue("Section:Key", default)</c>.</summary>
    private static string? CodeDefault(string configPath)
    {
        var root = Path.Combine(RepoRoot(), "azbakeya-backend");
        foreach (var file in Directory.EnumerateFiles(root, "*.cs", SearchOption.AllDirectories))
        {
            if (file.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}") ||
                file.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}")) continue;

            var source = File.ReadAllText(file);
            var match = Regex.Match(source,
                $"\"{Regex.Escape(configPath)}\"\\s*,\\s*(?<value>\"[^\"]*\"|true|false|-?[0-9.]+)");
            if (match.Success) return match.Groups["value"].Value.Trim('"');
        }

        return null;
    }

    [Fact]
    public void EveryDefaultRunbookDocumentsIsTheOneTheCodeUses()
    {
        var mismatches = new List<string>();
        var checkedRows = 0;

        foreach (var (key, documented) in DocumentedDefaults())
        {
            // Framework variables and one-address-per-entry lists are not settings this code owns.
            if (key.StartsWith("ASPNETCORE_", StringComparison.Ordinal)) continue;
            if (Regex.IsMatch(key, @"__\d+$")) continue;

            var configPath = key.Replace("__", ":", StringComparison.Ordinal);
            var fromJson = AppsettingsValue(configPath);
            string? actual;
            if (fromJson is { } element && element.ValueKind is JsonValueKind.String or JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False)
            {
                actual = element.ValueKind == JsonValueKind.String ? element.GetString() : element.GetRawText();
            }
            else
            {
                actual = CodeDefault(configPath);
            }

            if (actual is null)
            {
                mismatches.Add($"{key}: RUN.md documents `{documented}`, but neither appsettings.json nor a GetValue fallback in the code names it");
                continue;
            }

            checkedRows++;
            if (!string.Equals(actual, documented, StringComparison.Ordinal))
            {
                mismatches.Add($"{key}: RUN.md says `{documented}`, the code uses `{actual}`");
            }
        }

        Assert.True(checkedRows >= 7, $"only {checkedRows} defaults could be checked against the code");
        Assert.True(mismatches.Count == 0,
            "RUN.md's defaults table no longer matches the code:" + Environment.NewLine + string.Join(Environment.NewLine, mismatches));
    }
}
