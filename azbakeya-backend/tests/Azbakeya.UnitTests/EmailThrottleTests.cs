using Azbakeya.Infrastructure.Email;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The email budgets: a few per address an hour, and a larger total, so the signup and reset forms
/// cannot be used to fill an inbox or spend the mail provider's allowance.
/// </summary>
public class EmailThrottleTests
{
    private static InMemoryEmailThrottle Build(int perAddress = 3, int total = 400)
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Email:Throttle:PerAddressPerHour"] = perAddress.ToString(),
                ["Email:Throttle:TotalPerHour"] = total.ToString()
            })
            .Build();

        return new InMemoryEmailThrottle(config, NullLogger<InMemoryEmailThrottle>.Instance);
    }

    [Fact]
    public void Three_attempts_to_one_address_are_allowed_and_the_fourth_waits()
    {
        var throttle = Build();
        var now = DateTimeOffset.UtcNow;

        Assert.True(throttle.TryAcquire("someone@example.com", now));
        Assert.True(throttle.TryAcquire("someone@example.com", now));
        Assert.True(throttle.TryAcquire("someone@example.com", now));

        // A mistyped address and two retries are fine; a script pointed at an inbox is not.
        Assert.False(throttle.TryAcquire("someone@example.com", now));

        // The address is matched without regard to case, so changing the case is not a way round it.
        Assert.False(throttle.TryAcquire("SOMEONE@example.com", now));

        // A different person is unaffected.
        Assert.True(throttle.TryAcquire("someone.else@example.com", now));
    }

    [Fact]
    public void The_window_opens_again_after_an_hour()
    {
        var throttle = Build();
        var now = DateTimeOffset.UtcNow;

        for (var i = 0; i < 3; i++) Assert.True(throttle.TryAcquire("later@example.com", now));
        Assert.False(throttle.TryAcquire("later@example.com", now));

        Assert.True(throttle.TryAcquire("later@example.com", now.AddMinutes(61)));
    }

    [Fact]
    public void The_total_budget_caps_the_hour_whatever_the_addresses()
    {
        var throttle = Build(perAddress: 10, total: 5);
        var now = DateTimeOffset.UtcNow;

        for (var i = 0; i < 5; i++)
            Assert.True(throttle.TryAcquire($"person{i}@example.com", now));

        Assert.False(throttle.TryAcquire("one.more@example.com", now));
    }
}
