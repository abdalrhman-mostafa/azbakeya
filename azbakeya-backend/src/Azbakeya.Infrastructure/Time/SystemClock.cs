using Azbakeya.Application.Abstractions;

namespace Azbakeya.Infrastructure.Time;

public sealed class SystemClock : IClock
{
    public DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
}
