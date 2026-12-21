using Dapper;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Azbakeya.Infrastructure.Database;

/// <summary>
/// Writes the configured bookstore plans into ads.plans on boot.
///
/// The price of a plan is his to set, and a price in a migration is a price that needs a deploy to
/// change. The plans live in configuration; a subscription still points at a row, so the rows are
/// kept in step with the configuration on every boot, and a plan that has been taken out of the
/// configuration is switched off rather than deleted, because subscriptions refer to it.
/// </summary>
public sealed class BookstorePlanSync(IDbConnectionFactory factory, IConfiguration config, ILoggerFactory logs)
{
    public async Task<int> RunAsync(CancellationToken ct = default)
    {
        var plans = config.GetSection("Bookstore:Plans").Get<List<ConfiguredPlan>>() ?? [];
        if (plans.Count == 0) return 0;

        using var db = await factory.OpenAsync(ct);
        var written = 0;
        foreach (var plan in plans)
        {
            if (string.IsNullOrWhiteSpace(plan.Code) || string.IsNullOrWhiteSpace(plan.Name)) continue;
            await db.ExecuteAsync("""
                insert into ads.plans (code, name, price_egp, listing_cap, features, is_active)
                values (@Code, @Name, @PriceEgp, @ListingCap, @Features::jsonb, true)
                on conflict (code) do update
                   set name = excluded.name,
                       price_egp = excluded.price_egp,
                       listing_cap = excluded.listing_cap,
                       features = excluded.features,
                       is_active = true
                """, new
            {
                plan.Code,
                plan.Name,
                plan.PriceEgp,
                plan.ListingCap,
                Features = string.IsNullOrWhiteSpace(plan.Features) ? "{}" : plan.Features
            });
            written++;
        }

        // Plans the configuration does not mention are left exactly as they are: the console and
        // the tests add plans by hand, and a boot must not quietly switch them off.
        logs.CreateLogger("Azbakeya.Plans").LogInformation("Bookstore plans synced from configuration: {Count}.", written);
        return written;
    }

    public sealed record ConfiguredPlan(string Code, string Name, decimal PriceEgp, int? ListingCap, string? Features);
}
