using Azbakeya.Modules.Auth;
using Azbakeya.Modules.Auth.Contracts;
using Xunit;

namespace Azbakeya.UnitTests;

public class AuthValidatorTests
{
    private static RegisterRequest Valid() =>
        new("Nour Abdelrahman", "nour@example.com", "Passw0rd1", "+201000000001", "INDIVIDUAL", 1, null, true);

    [Fact]
    public void Valid_Registration_Has_No_Errors()
    {
        Assert.Empty(AuthValidator.ValidateRegistration(Valid()));
    }

    [Fact]
    public void Rejects_Missing_Terms_Acceptance()
    {
        var errors = AuthValidator.ValidateRegistration(Valid() with { AcceptedTerms = false });
        Assert.Contains("acceptedTerms", errors.Keys);
    }

    [Theory]
    [InlineData("short1")]
    [InlineData("allletters")]
    [InlineData("12345678")]
    public void Rejects_Weak_Passwords(string password)
    {
        Assert.Contains("password", AuthValidator.ValidateRegistration(Valid() with { Password = password }).Keys);
    }

    [Theory]
    [InlineData("not-an-email")]
    [InlineData("a@b")]
    public void Rejects_Bad_Email(string email)
    {
        Assert.Contains("email", AuthValidator.ValidateRegistration(Valid() with { Email = email }).Keys);
    }

    [Fact]
    public void Bookstore_Requires_Store_Name()
    {
        var errors = AuthValidator.ValidateRegistration(Valid() with { AccountType = "BOOKSTORE", StoreName = null });
        Assert.Contains("storeName", errors.Keys);
    }

    [Fact]
    public void Rejects_Unknown_Account_Type()
    {
        Assert.Contains("accountType", AuthValidator.ValidateRegistration(Valid() with { AccountType = "ADMIN" }).Keys);
    }

    [Fact]
    public void Rejects_Bad_Phone()
    {
        Assert.Contains("phone", AuthValidator.ValidateRegistration(Valid() with { Phone = "12ab" }).Keys);
    }
}
