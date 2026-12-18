using DbUp;
using DbUp.Engine;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Infrastructure.Database;

public sealed record MigrationResult(bool Successful, int ScriptsExecuted, IReadOnlyList<string> ExecutedScripts, string? Error);

/// <summary>DbUp, SQL-first. Migrations run in a single transaction per the schema header.</summary>
public sealed class DatabaseMigrator
{
    private readonly string _connectionString;
    private readonly string _scriptsPath;
    private readonly ILogger<DatabaseMigrator> _logger;

    public DatabaseMigrator(string connectionString, string scriptsPath, ILogger<DatabaseMigrator> logger)
    {
        _connectionString = connectionString;
        _scriptsPath = scriptsPath;
        _logger = logger;
    }

    /// <summary>
    /// Resolves the migration folder from the configured path, the current directory, the
    /// build output, or by walking up from the output directory.
    /// </summary>
    public static string ResolveScriptsPath(string? configured)
    {
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(configured))
        {
            candidates.Add(Path.IsPathRooted(configured) ? configured : Path.GetFullPath(configured));
        }

        candidates.Add(Path.Combine(Directory.GetCurrentDirectory(), "database", "migrations"));
        candidates.Add(Path.Combine(AppContext.BaseDirectory, "database", "migrations"));

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (var i = 0; i < 6 && dir is not null; i++, dir = dir.Parent)
        {
            candidates.Add(Path.Combine(dir.FullName, "database", "migrations"));
        }

        foreach (var candidate in candidates)
        {
            if (Directory.Exists(candidate) && Directory.EnumerateFiles(candidate, "*.sql").Any())
            {
                return candidate;
            }
        }

        return candidates[0];
    }

    public MigrationResult Run()
    {
        if (!Directory.Exists(_scriptsPath))
        {
            return new MigrationResult(false, 0, Array.Empty<string>(), $"Migration folder not found: {_scriptsPath}");
        }

        EnsureDatabase.For.PostgresqlDatabase(_connectionString);

        var upgrader = DeployChanges.To
            .PostgresqlDatabase(_connectionString)
            .WithScriptsFromFileSystem(_scriptsPath)
            .WithTransaction()
            .LogToConsole()
            .Build();

        var result = upgrader.PerformUpgrade();
        foreach (var script in result.Scripts)
        {
            _logger.LogInformation("Applied migration {Script}", script.Name);
        }

        return new MigrationResult(
            result.Successful,
            result.Scripts.Count(),
            result.Scripts.Select(s => s.Name).ToList(),
            result.Error?.Message);
    }
}
