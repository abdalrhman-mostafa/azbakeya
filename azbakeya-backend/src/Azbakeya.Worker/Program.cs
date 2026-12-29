using Azbakeya.Application.Abstractions;
using Azbakeya.Infrastructure.Database;
using Azbakeya.Infrastructure.Email;
using Azbakeya.Infrastructure.Push;
using Azbakeya.Infrastructure.Storage;
using Azbakeya.Worker;
using Azbakeya.Worker.Jobs;

var builder = Host.CreateApplicationBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("Postgres")
    ?? throw new InvalidOperationException("ConnectionStrings:Postgres is required.");

builder.Services.AddSingleton<IDbConnectionFactory, NpgsqlConnectionFactory>();
builder.Services.AddSingleton<IObjectStorage, S3ObjectStorage>();

// The reservation sweep ends holds, and a hold that ends has to tell the buyer. That is the same
// notice machinery the API uses - the in-app row inside the transaction, the push after it - so it
// is registered here rather than reimplemented in a job. Singletons because every one of these
// reads its state per call and holds nothing but the connection factory.
builder.Services.Configure<EmailOptions>(builder.Configuration.GetSection("Email"));
builder.Services.Configure<PushOptions>(builder.Configuration.GetSection("Push"));
builder.Services.AddSingleton<INotificationWriter, NotificationWriter>();
builder.Services.AddSingleton<INotificationRepository, NotificationRepository>();
builder.Services.AddSingleton<IUserRepository, UserRepository>();
builder.Services.AddSingleton<IEmailNoticeGate, EmailNoticeRepository>();
// The same switch the API uses. Until now the worker could only write mail to its own log, so the
// notices it sends - a reservation ending, and now the site probe's alert - went nowhere in
// production. With Email:Provider=smtp the worker sends them the way the API does.
var workerEmailProvider = (builder.Configuration["Email:Provider"] ?? "console").Trim();
if (workerEmailProvider.Equals("smtp", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
}
else
{
    builder.Services.AddSingleton<IEmailSender>(services => new ConsoleEmailSender(
        services.GetRequiredService<ILogger<ConsoleEmailSender>>(), includeBody: false));
}
builder.Services.AddSingleton<INotices, EmailNotices>();
builder.Services.AddSingleton<IPushSender, WebPushSender>();
builder.Services.AddSingleton<IPushNotifier, PushNotifier>();
builder.Services.AddSingleton<IReservationRepository, ReservationRepository>();
// The follower notices are delivered here rather than in the request that caused them, so the
// worker needs the two things that read a shop and its followers.
builder.Services.AddSingleton<IBookstoreRepository, BookstoreRepository>();
builder.Services.AddSingleton<IFollowerNotices, Azbakeya.Infrastructure.Notify.FollowerNotices>();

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
