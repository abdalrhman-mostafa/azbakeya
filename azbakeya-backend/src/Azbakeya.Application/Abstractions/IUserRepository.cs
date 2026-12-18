using Azbakeya.Domain.Users;

namespace Azbakeya.Application.Abstractions;

public interface IUserRepository
{
    Task<User?> FindByEmailAsync(string email, CancellationToken ct);
    Task<User?> FindByIdAsync(Guid id, CancellationToken ct);
    Task<bool> EmailExistsAsync(string email, CancellationToken ct);
    Task<bool> PhoneExistsAsync(string phone, CancellationToken ct);
    Task<Guid> CreateAsync(NewUser user, CancellationToken ct);
    Task UpdateProfileAsync(Guid userId, string fullName, string? whatsapp, string? facebook, short? districtId, CancellationToken ct);
    Task CreateBookstoreProfileAsync(Guid userId, string storeName, CancellationToken ct);
    Task<Guid?> FindOrCreateGoogleUserAsync(string providerUserId, string email, string fullName, DateTimeOffset verifiedAt, CancellationToken ct);
}
