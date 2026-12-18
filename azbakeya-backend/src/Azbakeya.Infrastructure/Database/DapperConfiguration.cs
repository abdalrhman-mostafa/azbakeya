using System.Data;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

/// <summary>
/// Npgsql returns `timestamptz` as <see cref="DateTime"/> (UTC) unless the connection asks for
/// DateTimeOffset. The domain models use <see cref="DateTimeOffset"/>, so a Dapper type handler
/// converts both ways instead of leaving every timestamptz column unmappable.
/// </summary>
public static class DapperConfiguration
{
    private static readonly object Gate = new();
    private static bool _configured;

    public static void EnsureConfigured()
    {
        if (_configured) return;

        lock (Gate)
        {
            if (_configured) return;
            SqlMapper.AddTypeHandler(new DateTimeOffsetHandler());
            SqlMapper.AddTypeHandler(new NullableDateTimeOffsetHandler());
            _configured = true;
        }
    }

    private sealed class DateTimeOffsetHandler : SqlMapper.TypeHandler<DateTimeOffset>
    {
        public override DateTimeOffset Parse(object value) => value switch
        {
            DateTimeOffset dto => dto,
            DateTime dt => new DateTimeOffset(DateTime.SpecifyKind(dt, DateTimeKind.Utc)),
            string s => DateTimeOffset.Parse(s, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.RoundtripKind),
            _ => throw new DataException($"Cannot convert {value.GetType()} to DateTimeOffset.")
        };

        public override void SetValue(IDbDataParameter parameter, DateTimeOffset value)
        {
            parameter.DbType = DbType.DateTimeOffset;
            parameter.Value = value;
        }
    }

    private sealed class NullableDateTimeOffsetHandler : SqlMapper.TypeHandler<DateTimeOffset?>
    {
        public override DateTimeOffset? Parse(object value) => value switch
        {
            null or DBNull => null,
            DateTimeOffset dto => dto,
            DateTime dt => new DateTimeOffset(DateTime.SpecifyKind(dt, DateTimeKind.Utc)),
            string s => DateTimeOffset.Parse(s, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.RoundtripKind),
            _ => throw new DataException($"Cannot convert {value.GetType()} to DateTimeOffset?.")
        };

        public override void SetValue(IDbDataParameter parameter, DateTimeOffset? value)
        {
            parameter.DbType = DbType.DateTimeOffset;
            parameter.Value = value.HasValue ? value.Value : DBNull.Value;
        }
    }
}
