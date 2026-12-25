using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The backend README opens with a map of the repository, and a map that names a folder nobody
/// created sends the next person looking for it. The list is short enough to check, so the check
/// keeps it honest instead of a second copy of the layout living somewhere else.
/// </summary>
public class BackendReadmeLayoutTests
{
    [Fact]
    public void EveryPathTheReadmeListsExists()
    {
        var root = RepoRoot();
        var readme = File.ReadAllText(Path.Combine(root, "README.md"));

        var block = Regex.Match(readme, "## Layout\\s*```[a-z]*\\n(?<body>.*?)```", RegexOptions.Singleline);
        Assert.True(block.Success, "the backend README no longer has a fenced layout block under '## Layout'");

        var listed = block.Groups["body"].Value
            .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(line => line.Split(' ', StringSplitOptions.RemoveEmptyEntries)[0])
            .Where(token => token.Length > 0)
            .ToList();

        Assert.True(listed.Count >= 10, $"read only {listed.Count} paths from the layout block");

        var missing = listed.Where(path => !File.Exists(Path.Combine(root, path)) && !Directory.Exists(Path.Combine(root, path))).ToList();
        Assert.True(missing.Count == 0,
            "the backend README lists paths that are not there:" + Environment.NewLine + string.Join(Environment.NewLine, missing));
    }

    private static string RepoRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "Azbakeya.slnx")))
        {
            directory = directory.Parent;
        }

        Assert.True(directory is not null, "could not find azbakeya-backend above the test binary");
        return directory!.FullName;
    }
}
