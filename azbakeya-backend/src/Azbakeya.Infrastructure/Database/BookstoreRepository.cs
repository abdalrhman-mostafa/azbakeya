using Microsoft.Extensions.Configuration;
using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class BookstoreRepository : IBookstoreRepository
{
    private const string ProfileColumns = """
        user_id AS UserId, store_name AS StoreName, bio AS Bio, listing_cap AS ListingCap,
        verified_at AS VerifiedAt, created_at AS CreatedAt, slug AS Slug
        """;

    private const string BranchColumns = """
        id AS Id, store_user_id AS StoreUserId, label AS Label, street_address AS StreetAddress,
        district_id AS DistrictId, lat AS Lat, lng AS Lng, phone AS Phone, working_hours::text AS WorkingHours,
        directions AS Directions
        """;

    /// <summary>
    /// The free ceiling: what an account has when it has bought nothing. Null means the
    /// configuration asked for no ceiling at all, which is not the same as a ceiling of zero.
    /// </summary>

    private readonly IDbConnectionFactory _factory;

    public BookstoreRepository(IDbConnectionFactory factory, IConfiguration config)
    {
        _factory = factory;
        // 25 published books for everyone who has bought nothing, unless configuration says
        // otherwise. A ceiling of 0 or less would be a bug, so it is read as no ceiling at all.
    }

    public async Task<BookstoreProfile?> GetProfileAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<BookstoreProfile>(
            $"select {ProfileColumns} from auth.bookstore_profiles where user_id = @userId", new { userId });
    }

    public async Task<BookstoreProfile?> GetProfileBySlugAsync(string slug, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var current = await db.QuerySingleOrDefaultAsync<BookstoreProfile>(
            $"select {ProfileColumns} from auth.bookstore_profiles where slug = @slug", new { slug });
        if (current is not null) return current;

        // An address the shop has left behind still finds the shop: the page it lands on redirects to
        // the current one, so a sticker printed last year is not a dead end.
        return await db.QuerySingleOrDefaultAsync<BookstoreProfile>($"""
            select {ProfileColumns} from auth.bookstore_profiles p
              join auth.store_slug_history h on h.user_id = p.user_id
             where h.slug = @slug
            """, new { slug });
    }

    public async Task<bool> IsSlugFreeAsync(string slug, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return !await db.ExecuteScalarAsync<bool>("""
            select exists (select 1 from auth.bookstore_profiles where slug = @slug)
                or exists (select 1 from auth.store_slug_history where slug = @slug)
            """, new { slug });
    }

    public async Task<string> SuggestSlugAsync(string slug, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var baseSlug = Slugify(slug);
        for (var n = 2; n < 500; n++)
        {
            var candidate = $"{baseSlug}-{n}";
            if (await IsSlugFreeAsync(candidate, ct)) return candidate;
        }
        return $"{baseSlug}-{Guid.NewGuid().ToString("N")[..6]}";
    }

    public async Task<bool> HasChangedSlugAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select slug_changed_at is not null from auth.bookstore_profiles where user_id = @userId",
            new { userId });
    }

    public string NormaliseSlug(string slug) => Slugify(slug);

    public async Task<SlugChange> ChangeSlugAsync(Guid userId, string slug, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        // The row is locked first: two saves of the same address at once would otherwise both read
        // "free" and one would lose on the unique index instead of being told plainly.
        var row = await db.QuerySingleOrDefaultAsync<(bool Exists, string? Slug, DateTimeOffset? ChangedAt)>("""
            select true as Exists, slug as Slug, slug_changed_at as ChangedAt
              from auth.bookstore_profiles where user_id = @userId for update
            """, new { userId }, tx);
        // No row at all is an account that is not a shop: it has nothing to name.
        if (!row.Exists) return SlugChange.NoShop;
        if (row.Slug is not null && string.Equals(row.Slug, slug, StringComparison.Ordinal))
            return SlugChange.Unchanged;
        // A shop that never had an address is not being changed: it is being given one, and the
        // once-only rule starts counting from there. Before this, a shop whose address was still
        // null could never be given one at all, and the picker sat disabled with "/s/null" in it.
        if (row.Slug is not null && row.ChangedAt is not null) return SlugChange.AlreadyChanged;

        var free = await db.ExecuteScalarAsync<bool>("""
            select not exists (select 1 from auth.bookstore_profiles where slug = @slug)
               and not exists (select 1 from auth.store_slug_history where slug = @slug)
            """, new { slug }, tx);
        if (!free) return SlugChange.Taken;

        // The history keeps the address being given up, and a shop that never had one has nothing
        // to give up: the insert used to run with a null slug on that first save and the NOT NULL
        // column threw, which reached the seller as a plain server error.
        if (row.Slug is not null)
        {
            await db.ExecuteAsync("""
                insert into auth.store_slug_history (slug, user_id) values (@slug, @userId)
                on conflict (slug) do nothing
                """, new { slug = row.Slug, userId }, tx);
        }
        await db.ExecuteAsync("""
            update auth.bookstore_profiles
               set slug = @slug,
                   -- The first address does not spend the one change.
                   slug_changed_at = case when slug is null then null else now() end
             where user_id = @userId
            """, new { slug, userId }, tx);
        tx.Commit();
        return SlugChange.Changed;
    }

    public async Task<BookstoreProfile> UpsertProfileAsync(Guid userId, string storeName, string? bio, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // The short address is given once, when the store is first saved, and the update below never
        // touches it: a shop that renames itself keeps the address already printed on its wall.
        var slug = await db.ExecuteScalarAsync<string?>(
            "select slug from auth.bookstore_profiles where user_id = @userId", new { userId });
        slug ??= await FreeSlugAsync(db, storeName, ct);

        return await db.QuerySingleAsync<BookstoreProfile>($"""
            insert into auth.bookstore_profiles (user_id, store_name, bio, slug)
            values (@userId, @storeName, @bio, @slug)
            on conflict (user_id) do update set
                store_name = excluded.store_name,
                bio = excluded.bio,
                -- A store created when the account registered was written without an address, and
                -- the update used to leave it that way for good: the row existed, so the address
                -- computed above was thrown away. Filling it in only when it is still empty keeps
                -- the promise the column makes - an address is given once and never changed.
                slug = coalesce(auth.bookstore_profiles.slug, excluded.slug)
            returning {ProfileColumns}
            """, new { userId, storeName, bio, slug });
    }

    /// <summary>
    /// The first free short address for a name: the name itself, then -2, -3 and so on. Two shops can
    /// be called the same thing, and the second one gets a suffix rather than an error, because a
    /// seller who cannot save their store has no way to fix it themselves.
    /// </summary>
    private static async Task<string> FreeSlugAsync(System.Data.IDbConnection db, string storeName, CancellationToken ct)
    {
        var baseSlug = Slugify(storeName);
        var candidate = baseSlug;
        for (var n = 2; ; n++)
        {
            var taken = await db.ExecuteScalarAsync<bool>(
                "select exists (select 1 from auth.bookstore_profiles where slug = @candidate)",
                new { candidate });
            if (!taken) return candidate;
            candidate = $"{baseSlug}-{n}";
        }
    }

    /// <summary>
    /// A name turned into an address: lowercase Latin, Arabic kept as Arabic, everything that is not
    /// a letter or a digit turned into a single dash, no dash at either end, and short enough to read
    /// off a sticker. A name that leaves nothing behind still gets an address rather than an error.
    /// </summary>
    public static string Slugify(string name)
    {
        var builder = new System.Text.StringBuilder(name.Length);
        var lastWasDash = false;
        foreach (var raw in name.Trim().ToLowerInvariant().Normalize(System.Text.NormalizationForm.FormC))
        {
            var keep = char.IsLetterOrDigit(raw);
            if (keep)
            {
                builder.Append(raw);
                lastWasDash = false;
            }
            else if (!lastWasDash && builder.Length > 0)
            {
                builder.Append('-');
                lastWasDash = true;
            }
        }

        var slug = builder.ToString().Trim('-');
        if (slug.Length > 48)
        {
            slug = slug[..48].TrimEnd('-');
        }

        return slug.Length > 0 ? slug : "store";
    }

    public async Task<IReadOnlyList<BookstoreBranch>> GetBranchesAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<BookstoreBranch>(
            $"select {BranchColumns} from auth.bookstore_branches where store_user_id = @userId order by id",
            new { userId });
        return rows.ToList();
    }

    public async Task<BookstoreBranch> AddBranchAsync(Guid userId, string? label, string streetAddress, short? districtId,
        decimal? lat, decimal? lng, string? phone, string? workingHoursJson, string? directions, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<BookstoreBranch>($"""
            insert into auth.bookstore_branches
                (store_user_id, label, street_address, district_id, lat, lng, phone, working_hours, directions)
            values (@userId, @label, @streetAddress, @districtId, @lat, @lng, @phone, @workingHours::jsonb, @directions)
            returning {BranchColumns}
            """, new { userId, label, streetAddress, districtId, lat, lng, phone, workingHours = workingHoursJson, directions });
    }

    public async Task<bool> UpdateBranchAsync(Guid userId, Guid branchId, string? label, string? streetAddress,
        short? districtId, string? phone, string? workingHoursJson, string? directions, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update auth.bookstore_branches
               set label = coalesce(@label, label),
                   street_address = coalesce(@streetAddress, street_address),
                   district_id = coalesce(@districtId, district_id),
                   phone = coalesce(@phone, phone),
                   working_hours = coalesce(@workingHours::jsonb, working_hours),
                   directions = coalesce(@directions, directions)
             where id = @branchId and store_user_id = @userId
            """, new { branchId, userId, label, streetAddress, districtId, phone, workingHours = workingHoursJson, directions });
        return affected > 0;
    }

    public async Task<bool> DeleteBranchAsync(Guid userId, Guid branchId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteAsync(
            "delete from auth.bookstore_branches where id = @branchId and store_user_id = @userId",
            new { branchId, userId }) > 0;
    }

    public async Task<int> CountActiveListingsAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<int>("""
            select count(*) from catalog.listings
             where seller_id = @userId and status in ('ACTIVE','RESERVED') and deleted_at is null
            """, new { userId });
    }

    public async Task<StorePlan?> GetActivePlanAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<StorePlan>("""
            select p.id as PlanId, p.code as PlanCode, p.name as PlanName, p.price_egp as PriceEgp,
                   p.listing_cap as ListingCap, s.starts_at as StartsAt, s.ends_at as EndsAt
              from ads.subscriptions s
              join ads.plans p on p.id = s.plan_id
             where s.store_user_id = @userId and s.status = 'ACTIVE' and s.ends_at > now()
             order by s.ends_at desc
             limit 1
            """, new { userId });
    }

    public async Task<StorePlan?> GrantPlanAsync(Guid userId, string planCode, int days, Guid adminId,
        string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();
        var planId = await db.ExecuteScalarAsync<short?>(
            "select id from ads.plans where code = @planCode and is_active", new { planCode }, tx);
        if (planId is null) return null;

        // One live plan per store: granting replaces whatever was running. A provider's checkout
        // would write exactly this row after a successful charge; nothing else has to change.
        await db.ExecuteAsync("""
            update ads.subscriptions set status = 'CANCELLED'
             where store_user_id = @userId and status = 'ACTIVE' and ends_at > now();
            insert into ads.subscriptions (store_user_id, plan_id, starts_at, ends_at, status)
            values (@userId, @planId, now(), now() + (@days || ' days')::interval, 'ACTIVE');
            """, new { userId, planId = planId.Value, days }, tx);

        // A plan is what an account may publish and how much room it buys, so the record keeps who
        // decided it, why, and which plan for how long - the same shape as a role change.
        await db.ExecuteAsync("""
            insert into moderation.actions (target_user_id, admin_id, action_type, reason)
            values (@userId, @adminId, 'GRANT_PLAN', @reason)
            """, new { userId, adminId, reason = $"{reason} [{planCode}, {days} days]" }, tx);

        tx.Commit();
        return await GetActivePlanAsync(userId, ct);
    }

    public async Task<bool> RevokePlanAsync(Guid userId, Guid adminId, string reason, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();
        var affected = await db.ExecuteAsync("""
            update ads.subscriptions set status = 'CANCELLED', ends_at = now()
             where store_user_id = @userId and status = 'ACTIVE' and ends_at > now()
            """, new { userId }, tx);
        if (affected == 0) return false;

        await db.ExecuteAsync("""
            insert into moderation.actions (target_user_id, admin_id, action_type, reason)
            values (@userId, @adminId, 'REVOKE_PLAN', @reason)
            """, new { userId, adminId, reason }, tx);

        tx.Commit();
        return true;
    }

    public async Task<IReadOnlyList<PlanCatalogueRow>> ListPlanCatalogueAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<PlanCatalogueRow>("""
            select code as Code, name as Name, price_egp as PriceEgp, listing_cap as ListingCap
              from ads.plans
             where is_active
             order by price_egp
            """);
        return rows.ToList();
    }

    public async Task<PlanState> GetPlanStateAsync(Guid userId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var state = await db.QuerySingleAsync<PlanState>("""
            select
              (select count(*) from catalog.listings l
                where l.seller_id = @userId and l.status in ('ACTIVE','RESERVED')
                  and l.deleted_at is null)::int as Published,
              -- There is no ceiling any more, so there is no number to report. The columns that
              -- held one (auth.bookstore_profiles.listing_cap, ads.plans.listing_cap) are still
              -- there and still hold what they held; nothing reads them.
              null::int as Cap,
              p.code as PlanCode, p.name as PlanName, live.ends_at as EndsAt
              from (select 1) one
              left join lateral (
                  select s.plan_id, s.ends_at from ads.subscriptions s
                   where s.store_user_id = @userId and s.status = 'ACTIVE' and s.ends_at > now()
                   order by s.ends_at desc limit 1) live on true
              left join ads.plans p on p.id = live.plan_id
            """, new { userId });
        return state;
    }

    /* ------------------------------------------------------------------ *
     * Following a shop
     * ------------------------------------------------------------------ */

    public async Task<int> CountFollowersAsync(Guid bookstoreId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await CountFollowersAsync(db, bookstoreId);
    }

    public async Task<bool> IsFollowingAsync(Guid bookstoreId, Guid followerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>("""
            select exists (select 1 from auth.bookstore_follows
                            where bookstore_id = @bookstoreId and follower_id = @followerId)
            """, new { bookstoreId, followerId });
    }

    public async Task<FollowState> FollowAsync(Guid bookstoreId, Guid followerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // A second click is the same row, not a second follower. The insert says so itself, which is
        // also what makes two clicks that arrive at once land on one row rather than a unique-index
        // error the page would have to explain.
        await db.ExecuteAsync("""
            insert into auth.bookstore_follows (bookstore_id, follower_id)
            values (@bookstoreId, @followerId)
            on conflict (bookstore_id, follower_id) do nothing
            """, new { bookstoreId, followerId });

        return new FollowState(true, await CountFollowersAsync(db, bookstoreId));
    }

    public async Task<FollowState> UnfollowAsync(Guid bookstoreId, Guid followerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);

        // Deleting a row that is not there is not an error: the answer is the state after the call.
        await db.ExecuteAsync("""
            delete from auth.bookstore_follows
             where bookstore_id = @bookstoreId and follower_id = @followerId
            """, new { bookstoreId, followerId });

        return new FollowState(false, await CountFollowersAsync(db, bookstoreId));
    }

    public async Task<IReadOnlyList<Guid>> ListNewBookFollowersAsync(Guid bookstoreId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<Guid>("""
            select f.follower_id
              from auth.bookstore_follows f
              left join notifications.preferences p on p.user_id = f.follower_id
             where f.bookstore_id = @bookstoreId
               and coalesce(p.new_listing_enabled, true)
             order by f.created_at
            """, new { bookstoreId });
        return rows.ToList();
    }

    /// <summary>
    /// The count, on a connection the caller already has open: every follow change answers with the
    /// number it left behind, and the insert and the count should see the same database.
    /// </summary>
    private static async Task<int> CountFollowersAsync(System.Data.IDbConnection db, Guid bookstoreId) =>
        await db.ExecuteScalarAsync<int>(
            "select count(*) from auth.bookstore_follows where bookstore_id = @bookstoreId",
            new { bookstoreId });

}
