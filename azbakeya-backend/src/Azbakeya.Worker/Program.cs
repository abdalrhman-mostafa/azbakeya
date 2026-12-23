using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Storage;
using Azbakeya.Worker;
using Azbakeya.Worker.Jobs;

var builder = Host.CreateApplicationBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("Postgres")
    ?? throw new InvalidOperationException("ConnectionStrings:Postgres is required.");

builder.Services.AddSingleton<IDbConnectionFactory, NpgsqlConnectionFactory>();
builder.Services.AddSingleton<IObjectStorage, R2ObjectStorage>();
builder.Services.AddSingleton<WorkerJobs>();
builder.Services.AddSingleton<WorkerRunner>();

if (args.Contains("--run-once"))
{
    try
    {
        using var host = builder.Build();
        var runner = host.Services.GetRequiredService<WorkerRunner>();
        var results = await runner.RunAllOnceAsync(CancellationToken.None);
        var failed = 0;
        foreach (var result in results)
        {
            if (!result.Succeeded)
            {
                failed++;
                Console.Error.WriteLine($"{result.Name}: FAILED error={result.Error}");
            }
            else
            {
                Console.WriteLine($"{result.Name}: affected={result.Affected}{(result.Note is null ? "" : $" note={result.Note}")}");
            }
        }
        return failed == 0 ? 0 : 1;
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine($"worker --run-once failed: {ex.Message}");
        return 1;
    }
}

builder.Services.AddHostedService<Worker>();
builder.Services.AddHostedService<DailyWorker>();

var app = builder.Build();
app.Run();
return 0;
