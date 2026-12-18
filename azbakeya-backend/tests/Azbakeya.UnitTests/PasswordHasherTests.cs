using Azbakeya.Infrastructure.Security;
using Xunit;

namespace Azbakeya.UnitTests;

public class PasswordHasherTests
{
    private readonly Argon2PasswordHasher _hasher = new();

    [Fact]
    public void Hash_Then_Verify_Returns_True()
    {
        var hash = _hasher.Hash("CorrectHorse9");
        Assert.True(_hasher.Verify("CorrectHorse9", hash));
    }

    [Fact]
    public void Hash_Is_Salted_So_Two_Hashes_Differ()
    {
        Assert.NotEqual(_hasher.Hash("SamePassword1"), _hasher.Hash("SamePassword1"));
    }

    [Fact]
    public void Verify_Rejects_Wrong_Password()
    {
        var hash = _hasher.Hash("CorrectHorse9");
        Assert.False(_hasher.Verify("correcthorse9", hash));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not-a-hash")]
    [InlineData("$argon2id$v=19$m=19456,t=2,p=1$onlyone$")]
    public void Verify_Rejects_Malformed_Hash(string malformed)
    {
        Assert.False(_hasher.Verify("CorrectHorse9", malformed));
    }

    [Fact]
    public void Hash_Uses_Argon2id_With_Owasp_Parameters()
    {
        Assert.StartsWith("$argon2id$v=19$m=19456,t=2,p=1$", _hasher.Hash("CorrectHorse9"));
    }
}
