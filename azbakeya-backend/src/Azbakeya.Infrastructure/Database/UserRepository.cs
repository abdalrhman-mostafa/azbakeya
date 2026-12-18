using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class UserRepository : IUserRepository
{
    private const string SelectColumns = """
        id, full_name AS FullName, email, phone, password_hash AS PasswordHash,
        account_type AS AccountType, account_status AS AccountStatus, district_id AS DistrictId,
        avatar_url AS AvatarUrl, whatsapp_number AS WhatsappNumber, facebook_url AS FacebookUrl,
        email_verified_at AS EmailVerifiedAt, created_at AS CreatedAt
        """;

    private readonly IDbConnectionFactory _factory;

    public UserRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<User?> FindByEmailAsync(string email, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<UserRow>(
            $"select {SelectColumns} from auth.users where lower(email) = lower(@email) limit 1",
            new { email });
        return row?.ToDomain();
    }

    public async Task<User?> FindByIdAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<UserRow>(
            $"select {SelectColumns} from auth.users where id = @id",
            new { id });
        return row?.ToDomain();
    }

    public async Task<bool> EmailExistsAsync(string email, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select exists(select 1 from auth.users where lower(email) = lower(@email))", new { email });
    }

    public async Task<bool> PhoneExistsAsync(string phone, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select exists(select 1 from auth.users where phone = @phone)", new { phone });
    }

    public async Task<Guid> CreateAsync(NewUser user, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<Guid>("""
            insert into auth.users
                (full_name, email, phone, password_hash, account_type, account_status, district_id,
                 whatsapp_number, email_verified_at)
            values
                (@FullName, @Email, @Phone, @PasswordHash, @AccountType, @AccountStatus, @DistrictId,
                 @WhatsappNumber, @EmailVerifiedAt)
            returning id
            """, new
        {
            user.FullName,
            user.Email,
            user.Phone,
            user.PasswordHash,
            AccountType = user.AccountType.ToString(),
            AccountStatus = user.AccountStatus.ToString(),
            user.DistrictId,
            user.WhatsappNumber,
            user.EmailVerifiedAt
        });
    }

    public async Task UpdateProfileAsync(Guid userId, string fullName, string? whatsapp, string? facebook, short? districtId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            update auth.users
               set full_name = @fullName,
                   whatsapp_number = @whatsapp,
                   facebook_url = @facebook,
                   district_id = @districtId,
                   updated_at = now()
             where id = @userId
            """, new { userId, fullName, whatsapp, facebook, districtId });
    }

    public async Task CreateBookstoreProfileAsync(Guid userId, string storeName, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into auth.bookstore_profiles (user_id, store_name)
            values (@userId, @storeName)
            on conflict (user_id) do update set store_name = excluded.store_name, updated_at = now()
            """, new { userId, storeName });
    }

    public async Task<Guid?> FindOrCreateGoogleUserAsync(string providerUserId, string email, string fullName, DateTimeOffset verifiedAt, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var existing = await db.QuerySingleOrDefaultAsync<Guid?>("""
            select user_id from auth.oauth_identities
             where provider = 'GOOGLE' and provider_user_id = @providerUserId
            """, new { providerUserId }, tx);

        if (existing is { } found)
        {
            tx.Commit();
            return found;
        }

        var byEmail = await db.QuerySingleOrDefaultAsync<Guid?>(
            "select id from auth.users where lower(email) = lower(@email) limit 1", new { email }, tx);

        var userId = byEmail ?? await db.ExecuteScalarAsync<Guid>("""
            insert into auth.users (full_name, email, account_type, account_status, email_verified_at)
            values (@fullName, @email, 'INDIVIDUAL', 'ACTIVE', @verifiedAt)
            returning id
            """, new { fullName, email, verifiedAt }, tx);

        await db.ExecuteAsync("""
            insert into auth.oauth_identities (provider, provider_user_id, user_id)
            values ('GOOGLE', @providerUserId, @userId)
            on conflict (provider, provider_user_id) do nothing
            """, new { providerUserId, userId }, tx);

        tx.Commit();
        return userId;
    }

    private sealed class UserRow
    {
        public Guid Id { get; init; }
        public string FullName { get; init; } = "";
        public string? Email { get; init; }
        public string? Phone { get; init; }
        public string? PasswordHash { get; init; }
        public string AccountType { get; init; } = "INDIVIDUAL";
        public string AccountStatus { get; init; } = "ACTIVE";
        public short? DistrictId { get; init; }
        public string? AvatarUrl { get; init; }
        public string? WhatsappNumber { get; init; }
        public string? FacebookUrl { get; init; }
        public DateTimeOffset? EmailVerifiedAt { get; init; }
        public DateTimeOffset CreatedAt { get; init; }

        public User ToDomain() => new()
        {
            Id = Id,
            FullName = FullName,
            Email = Email,
            Phone = Phone,
            PasswordHash = PasswordHash,
            AccountType = Enum.Parse<AccountType>(AccountType),
            AccountStatus = Enum.Parse<AccountStatus>(AccountStatus),
            DistrictId = DistrictId,
            AvatarUrl = AvatarUrl,
            WhatsappNumber = WhatsappNumber,
            FacebookUrl = FacebookUrl,
            EmailVerifiedAt = EmailVerifiedAt,
            CreatedAt = CreatedAt
        };
    }
}
