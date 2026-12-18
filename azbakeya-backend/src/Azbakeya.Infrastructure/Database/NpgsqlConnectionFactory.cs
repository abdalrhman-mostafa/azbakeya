using System.Data;
using Microsoft.Extensions.Configuration;
using Npgsql;

namespace Azbakeya.Infrastructure.Database;

public interface IDbConnectionFactory
{
    Task<IDbConnection> OpenAsync(CancellationToken ct);
}

public sealed class NpgsqlConnectionFactory : IDbConnectionFactory
{
    private readonly string _connectionString;

    public NpgsqlConnectionFactory(IConfiguration configuration)
    {
        DapperConfiguration.EnsureConfigured();

        _connectionString = configuration.GetConnectionString("Postgres")
            ?? throw new InvalidOperationException("ConnectionStrings:Postgres is not configured.");
    }

    public async Task<IDbConnection> OpenAsync(CancellationToken ct)
    {
        var connection = new NpgsqlConnection(_connectionString);
        await connection.OpenAsync(ct);
        return connection;
    }
}
