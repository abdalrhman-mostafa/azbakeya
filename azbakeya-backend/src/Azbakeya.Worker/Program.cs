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
    using var host = builder.Build();
    var runner = host.Services.GetRequiredService<WorkerRunner>();
    var results = await runner.RunAllOnceAsync(CancellationToken.None);
    foreach (var result in results)
        Console.WriteLine($"{result.Name}: affected={result.Affected}{(result.Note is null ? "" : $" note={result.Note}")}");
    return 0;
}

builder.Services.AddHostedService<Worker>();
builder.Services.AddHostedService<DailyWorker>();

var app = builder.Build();
app.Run();
return 0;
