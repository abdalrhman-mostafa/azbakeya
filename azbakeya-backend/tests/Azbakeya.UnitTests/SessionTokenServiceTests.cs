using Azbakeya.Infrastructure.Security;
using Xunit;

namespace Azbakeya.UnitTests;

public class SessionTokenServiceTests
{
    private readonly SessionTokenService _service = new();

    [Fact]
    public void Tokens_Are_Unique_And_Long_Enough()
    {
        var a = _service.CreateToken();
        Assert.NotEqual(a, _service.CreateToken());
        Assert.True(a.Length >= 43);
    }

    [Fact]
    public void Hash_Is_Stable_And_Not_The_Token()
    {
        var token = _service.CreateToken();
        Assert.Equal(_service.Hash(token), _service.Hash(token));
        Assert.NotEqual(token, _service.Hash(token));
        Assert.Equal(64, _service.Hash(token).Length);
    }
}
