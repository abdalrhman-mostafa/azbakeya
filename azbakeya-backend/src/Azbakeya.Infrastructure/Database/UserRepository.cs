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
        instagram_handle AS InstagramHandle,
        website_url AS WebsiteUrl, tiktok_handle AS TikTokUrl,
        email_verified_at AS EmailVerifiedAt, created_at AS CreatedAt,
        onboarding_completed_at AS OnboardingCompletedAt, preferred_language AS PreferredLanguage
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

    public async Task<IReadOnlyList<User>> ListActiveAdminsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<UserRow>($"""
            select {SelectColumns} from auth.users
             where account_type = 'ADMIN' and deleted_at is null and account_status = 'ACTIVE'
             order by created_at
            """);
        return rows.Select(row => row.ToDomain()).ToList();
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
                 whatsapp_number, email_verified_at, preferred_language)
            values
                (@FullName, @Email, @Phone, @PasswordHash, @AccountType, @AccountStatus, @DistrictId,
                 @WhatsappNumber, @EmailVerifiedAt, @PreferredLanguage)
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
            user.EmailVerifiedAt,
            user.PreferredLanguage
        });
    }

    public async Task UpdateProfileAsync(Guid userId, string fullName, string? whatsapp, string? facebook, string? instagram,
        string? website, string? tiktok, short? districtId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            update auth.users
               set full_name = @fullName,
                   whatsapp_number = @whatsapp,
                   facebook_url = @facebook,
                   instagram_handle = @instagram,
                   website_url = @website,
                   tiktok_handle = @tiktok,
                   district_id = @districtId,
                   updated_at = now()
             where id = @userId
            """, new { userId, fullName, whatsapp, facebook, instagram, website, tiktok, districtId });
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
                   u.instagram_handle           as InstagramHandle,
                   u.website_url                as WebsiteUrl,
                   u.tiktok_handle              as TikTokUrl,
                   u.district_id                as DistrictId,
                   u.created_at                 as CreatedAt,
                   bp.store_name                as StoreName
              from auth.users u
              left join auth.bookstore_profiles bp on bp.user_id = u.id
             where u.id = @id
            """, new { id });
        return row?.ToPublic();
    }

    public async Task<bool> SetPreferredLanguageAsync(Guid userId, string language, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update auth.users
               set preferred_language = @language,
                   updated_at = now()
             where id = @userId
            """, new { userId, language });
        return affected > 0;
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
        public string? InstagramHandle { get; init; }
        public string? WebsiteUrl { get; init; }
        public string? TikTokUrl { get; init; }
        public DateTimeOffset? EmailVerifiedAt { get; init; }
        public DateTimeOffset CreatedAt { get; init; }
        public DateTimeOffset? OnboardingCompletedAt { get; init; }
        public string PreferredLanguage { get; init; } = "en";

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
            InstagramHandle = InstagramHandle,
            WebsiteUrl = WebsiteUrl,
            TikTokUrl = TikTokUrl,
            EmailVerifiedAt = EmailVerifiedAt,
            CreatedAt = CreatedAt,
            OnboardingCompletedAt = OnboardingCompletedAt,
            PreferredLanguage = PreferredLanguage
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
        public string? InstagramHandle { get; init; }
        public string? WebsiteUrl { get; init; }
        public string? TikTokUrl { get; init; }
        public short? DistrictId { get; init; }
        public DateTimeOffset CreatedAt { get; init; }
        public string? StoreName { get; init; }

        public PublicUserProfile ToPublic() => new(
            Id, DisplayName, AccountType, Verified, Bio, WhatsappNumber, FacebookUrl,
            DistrictId, CreatedAt, StoreName, InstagramHandle, WebsiteUrl, TikTokUrl);
    }

    public async Task<bool> CloseAccountAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // Banned as well as stamped, like a moderator's deletion: a session that is already open is
        // refused on its next request and every read filters the row out. The contact details go,
        // because they are the part of the row that belongs to a person rather than to a record.
        var affected = await db.ExecuteAsync("""
            update auth.users
               set deleted_at = @now, account_status = 'BANNED', updated_at = @now,
                   whatsapp_number = null, facebook_url = null, avatar_url = null,
                   instagram_handle = null, website_url = null, tiktok_handle = null
             where id = @userId and deleted_at is null
            """, new { userId, now }, tx);

        if (affected == 0) return false;

        // What they published stops being offered. The rows stay, stamped, so a buyer's history and
        // the moderation record still make sense.
        await db.ExecuteAsync("""
            update catalog.listings
               set deleted_at = @now, updated_at = @now
             where seller_id = @userId and deleted_at is null
            """, new { userId, now }, tx);

        await db.ExecuteAsync("""
            update auth.user_sessions set revoked_at = @now
             where user_id = @userId and revoked_at is null
            """, new { userId, now }, tx);

        await db.ExecuteAsync("delete from notifications.push_tokens where user_id = @userId",
            new { userId }, tx);

        tx.Commit();
        return true;
    }

    public async Task<Dictionary<string, object>?> ExportAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        var account = await RowsAsync(db, """
            select full_name, email, phone, whatsapp_number, facebook_url, account_type,
                   account_status, district_id, created_at, email_verified_at
              from auth.users where id = @userId
            """, new { userId });
        if (account.Count == 0) return null;

        // Only what is theirs: their own messages, not the other side of a conversation, and only
        // the listings they published. A block names the other account so the reader can recognise
        // it, and nothing else about that person.
        return new Dictionary<string, object>
        {
            ["exportedAt"] = DateTimeOffset.UtcNow,
            ["account"] = account[0],
            ["listings"] = await RowsAsync(db, """
                select id, title, author_text, isbn_13, condition, listing_type, price_egp, quantity,
                       description, status, created_at, updated_at
                  from catalog.listings where seller_id = @userId order by created_at
                """, new { userId }),
            ["favorites"] = await RowsAsync(db, """
                select l.title, l.author_text, f.created_at
                  from catalog.favorites f join catalog.listings l on l.id = f.listing_id
                 where f.user_id = @userId order by f.created_at
                """, new { userId }),
            ["messagesSent"] = await RowsAsync(db, """
                select conversation_id, body, created_at
                  from chat.messages where sender_id = @userId order by created_at
                """, new { userId }),
            ["exchangeProposals"] = await RowsAsync(db, """
                select id, target_listing_id, status, cash_difference_egp, created_at, completed_at
                  from exchange.proposals
                 where proposer_id = @userId or receiver_id = @userId
                 order by created_at
                """, new { userId }),
            ["notifications"] = await RowsAsync(db, """
                select title_en, body_en, created_at, read_at
                  from notifications.notifications where recipient_id = @userId order by created_at
                """, new { userId }),
            ["blocks"] = await RowsAsync(db, """
                select blocked_id, created_at from chat.blocks where blocker_id = @userId
                """, new { userId }),
            ["store"] = await RowsAsync(db, """
                select store_name, bio, created_at from auth.bookstore_profiles where user_id = @userId
                """, new { userId }),
            ["storeBranches"] = await RowsAsync(db, """
                select label, street_address, district_id, phone, working_hours
                  from auth.bookstore_branches where store_user_id = @userId
                """, new { userId }),
        };
    }

    /// <summary>Rows as plain dictionaries, so the export is JSON without a type per table.</summary>
    private static async Task<List<object>> RowsAsync(
        System.Data.IDbConnection db, string sql, object param)
    {
        var rows = await db.QueryAsync(sql, param);
        return rows
            .Select(row => (object)new Dictionary<string, object>(
                (IDictionary<string, object>)row))
            .ToList();
    }
}
