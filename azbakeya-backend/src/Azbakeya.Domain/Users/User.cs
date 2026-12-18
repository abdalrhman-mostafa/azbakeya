namespace Azbakeya.Domain.Users;

public sealed record User
{
    public required Guid Id { get; init; }
    public required string FullName { get; init; }
    public string? Email { get; init; }
    public string? Phone { get; init; }
    public string? PasswordHash { get; init; }
    public required AccountType AccountType { get; init; }
    public required AccountStatus AccountStatus { get; init; }
    public short? DistrictId { get; init; }
    public string? AvatarUrl { get; init; }
    public string? WhatsappNumber { get; init; }
    public string? FacebookUrl { get; init; }
    public DateTimeOffset? EmailVerifiedAt { get; init; }
    public DateTimeOffset CreatedAt { get; init; }

    public bool CanSignIn => AccountStatus is AccountStatus.ACTIVE or AccountStatus.PENDING_VERIFICATION;
}
