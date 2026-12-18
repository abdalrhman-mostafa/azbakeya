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
    [InlineData("nour@@example.com")]        // one @, not two
    [InlineData("nour@example")]             // a domain needs an ending
    [InlineData("nour@example..com")]        // an empty label
    [InlineData("nour@example.c")]           // a one-letter ending is not a domain
    [InlineData("nour @example.com")]        // no whitespace inside an address
    [InlineData("@example.com")]
    [InlineData("nour@")]
    [InlineData("nour@-example.com")]
    [InlineData("nour(at)example.com")]
    public void Rejects_Bad_Email(string email)
    {
        Assert.Contains("email", AuthValidator.ValidateRegistration(Valid() with { Email = email }).Keys);
    }

    [Theory]
    [InlineData("nour@mailinator.com")]      // a throwaway service
    [InlineData("nour@inbox.mailinator.com")]
    [InlineData("nour@yopmail.fr")]
    public void Rejects_Disposable_Email(string email)
    {
        Assert.Contains("email", AuthValidator.ValidateRegistration(Valid() with { Email = email }).Keys);
    }

    [Theory]
    [InlineData(" nour@example.com ")]
    [InlineData("nour.reads+books@example.co.uk")]
    [InlineData("NOUR@EXAMPLE.COM")]
    public void Accepts_Real_Email(string email)
    {
        Assert.DoesNotContain("email", AuthValidator.ValidateRegistration(Valid() with { Email = email }).Keys);
    }

    [Theory]
    [InlineData("N0ur Abdelrahman")]         // a digit is not a name
    [InlineData("Nour <script>")]
    [InlineData("A")]                        // one letter is not a full name
    [InlineData("  ")]
    [InlineData("12345")]
    public void Rejects_Bad_Name(string name)
    {
        Assert.Contains("fullName", AuthValidator.ValidateRegistration(Valid() with { FullName = name }).Keys);
    }

    [Theory]
    [InlineData("Nour Abdelrahman")]
    [InlineData("  Nour Abdelrahman  ")]
    [InlineData("Nour A. Abdelrahman")]
    [InlineData("Nour O'Neil-Salem")]
    [InlineData("نور عبد الرحمن")]           // an Arabic name is a name
    public void Accepts_Real_Name(string name)
    {
        Assert.DoesNotContain("fullName", AuthValidator.ValidateRegistration(Valid() with { FullName = name }).Keys);
    }

    [Theory]
    [InlineData("+20 100 123 4567")]
    [InlineData("01001234567")]              // the Egyptian mobile typed locally
    [InlineData("+44 7700 900123")]
    public void Accepts_Real_Phone(string phone)
    {
        Assert.DoesNotContain("phone", AuthValidator.ValidateRegistration(Valid() with { Phone = phone }).Keys);
    }

    [Theory]
    [InlineData("0123456789")]               // an Egyptian landline typed locally
    [InlineData("07911123456")]              // a UK mobile with no country code
    [InlineData("+20 100 123")]              // too short for Egypt
    [InlineData("+20 0000 000 000")]         // a national number never starts with 0
    [InlineData("12345")]
    public void Rejects_Phone_That_Cannot_Exist(string phone)
    {
        Assert.Contains("phone", AuthValidator.ValidateRegistration(Valid() with { Phone = phone }).Keys);
    }

    [Fact]
    public void Phone_Is_Optional()
    {
        Assert.DoesNotContain("phone", AuthValidator.ValidateRegistration(Valid() with { Phone = null }).Keys);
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
