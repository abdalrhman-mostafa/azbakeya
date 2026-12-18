namespace Azbakeya.Application.Abstractions;

public interface IClock
{
    DateTimeOffset UtcNow { get; }
}
