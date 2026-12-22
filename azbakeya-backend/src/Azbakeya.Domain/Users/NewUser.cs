namespace Azbakeya.Domain.Users;

public sealed record NewUser
{
    public required string FullName { get; init; }
    public string? Email { get; init; }
    public string? Phone { get; init; }
    public string? PasswordHash { get; init; }
    public required AccountType AccountType { get; init; }
    public AccountStatus AccountStatus { get; init; } = AccountStatus.ACTIVE;
    public short? DistrictId { get; init; }
    public string? WhatsappNumber { get; init; }
    public DateTimeOffset? EmailVerifiedAt { get; init; }

    /// <summary>The language the account reads in, taken from the page it signed up on.</summary>
    public string PreferredLanguage { get; init; } = "en";
}
