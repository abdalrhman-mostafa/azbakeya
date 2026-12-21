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
        email_verified_at AS EmailVerifiedAt, created_at AS CreatedAt,
        onboarding_completed_at AS OnboardingCompletedAt
        """;

    private readonly IDbConnectionFactory _factory;

    public UserRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<User?> FindByEmailAsync(string email, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<UserRow>(
            $"select {SelectColumns} from auth.users where lower(email) = lower(@email) and deleted_at is null limit 1",
            new { email });
        return row?.ToDomain();
    }

    public async Task<User?> FindByIdAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<UserRow>(
            $"select {SelectColumns} from auth.users where id = @id and deleted_at is null",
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

    public async Task<PublicUserProfile?> FindPublicProfileAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<PublicUserRow>("""
            select u.id                         as Id,
                   coalesce(bp.store_name, u.full_name) as DisplayName,
                   u.account_type               as AccountType,
                   (bp.verified_at is not null) as Verified,
                   bp.bio                       as Bio,
                   u.whatsapp_number            as WhatsappNumber,
                   u.facebook_url               as FacebookUrl,
                   u.district_id                as DistrictId,
                   u.created_at                 as CreatedAt,
                   bp.store_name                as StoreName
              from auth.users u
              left join auth.bookstore_profiles bp on bp.user_id = u.id
             where u.id = @id
            """, new { id });
        return row?.ToPublic();
    }

    public async Task<bool> SetEmailVerifiedAsync(Guid userId, DateTimeOffset verifiedAt, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update auth.users
               set email_verified_at = coalesce(email_verified_at, @verifiedAt),
                   updated_at = now()
             where id = @userId
            """, new { userId, verifiedAt });
        return affected > 0;
    }

    public async Task CompleteOnboardingAsync(Guid userId, string? phone, short? districtId, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            update auth.users
               set phone = coalesce(@phone, phone),
                   whatsapp_number = coalesce(whatsapp_number, @phone),
                   district_id = coalesce(@districtId, district_id),
                   onboarding_completed_at = coalesce(onboarding_completed_at, @now),
                   updated_at = now()
             where id = @userId
            """, new { userId, phone, districtId, now });
    }

    public async Task SkipOnboardingAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            update auth.users
               set onboarding_completed_at = coalesce(onboarding_completed_at, @now),
                   updated_at = now()
             where id = @userId
            """, new { userId, now });
    }

    public async Task<bool> SetSellingAccountTypeAsync(Guid userId, AccountType accountType, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update auth.users
               set account_type = @accountType,
                   updated_at = now()
             where id = @userId
               and account_type <> 'ADMIN'
               and not exists (select 1 from catalog.listings l where l.seller_id = @userId)
            """, new { userId, accountType = accountType.ToString() });
        return affected > 0;
    }

    public async Task<bool> SetPasswordHashAsync(Guid userId, string passwordHash, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update auth.users
               set password_hash = @passwordHash,
                   updated_at = now()
             where id = @userId
            """, new { userId, passwordHash });
        return affected > 0;
    }

    public async Task<GoogleLinkResult> LinkOrCreateGoogleUserAsync(GoogleUserInfo identity, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var existingIdentity = await db.QuerySingleOrDefaultAsync<Guid?>("""
            select user_id from auth.oauth_identities
             where provider = 'GOOGLE' and provider_user_id = @providerUserId
            """, new { providerUserId = identity.ProviderUserId }, tx);

        if (existingIdentity is { } known)
        {
            tx.Commit();
            return new GoogleLinkResult(GoogleLinkStatus.Linked, known);
        }

        // Without a confirmed address, Google is only repeating what someone typed when they made
        // the Google account. Joining it to an existing Azbakeya account would hand that account to
        // whoever typed it, so nothing is linked and nothing is created.
        if (!identity.EmailVerified)
        {
            tx.Rollback();
            return new GoogleLinkResult(GoogleLinkStatus.EmailUnverified, null);
        }

        var byEmail = await db.QuerySingleOrDefaultAsync<Guid?>(
            "select id from auth.users where lower(email) = lower(@email) limit 1",
            new { email = identity.Email }, tx);

        Guid userId;
        GoogleLinkStatus status;

        if (byEmail is { } found)
        {
            userId = found;
            status = GoogleLinkStatus.Linked;
            // Google has now proved the address this account already claimed, so it is verified.
            // The password that account was registered with is not the owner's: whoever typed the
            // address first chose it. It stops working here, and so does every session that account
            // already had, in this same transaction. The owner signs in with Google, or asks for a
            // reset, and the account is theirs alone from this point.
            await db.ExecuteAsync("""
                update auth.users
                   set email_verified_at = coalesce(email_verified_at, @now),
                       password_hash = null,
                       updated_at = now()
                 where id = @userId
                """, new { userId, now }, tx);

            await db.ExecuteAsync("""
                update auth.user_sessions
                   set revoked_at = @now
                 where user_id = @userId and revoked_at is null
                """, new { userId, now }, tx);
        }
        else
        {
            userId = await db.ExecuteScalarAsync<Guid>("""
                insert into auth.users (full_name, email, account_type, account_status, email_verified_at)
                values (@fullName, @email, 'INDIVIDUAL', 'ACTIVE', @now)
                returning id
                """, new { fullName = identity.FullName, email = identity.Email, now }, tx);
            status = GoogleLinkStatus.Created;
        }

        await db.ExecuteAsync("""
            insert into auth.oauth_identities (provider, provider_user_id, user_id)
            values ('GOOGLE', @providerUserId, @userId)
            on conflict (provider, provider_user_id) do nothing
            """, new { providerUserId = identity.ProviderUserId, userId }, tx);

        tx.Commit();
        return new GoogleLinkResult(status, userId);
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
        public DateTimeOffset? OnboardingCompletedAt { get; init; }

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
            CreatedAt = CreatedAt,
            OnboardingCompletedAt = OnboardingCompletedAt
        };
    }

    private sealed class PublicUserRow
    {
        public Guid Id { get; init; }
        public string DisplayName { get; init; } = "";
        public string AccountType { get; init; } = "INDIVIDUAL";
        public bool Verified { get; init; }
        public string? Bio { get; init; }
        public string? WhatsappNumber { get; init; }
        public string? FacebookUrl { get; init; }
        public short? DistrictId { get; init; }
        public DateTimeOffset CreatedAt { get; init; }
        public string? StoreName { get; init; }

        public PublicUserProfile ToPublic() => new(
            Id, DisplayName, AccountType, Verified, Bio, WhatsappNumber, FacebookUrl,
            DistrictId, CreatedAt, StoreName);
    }
}
