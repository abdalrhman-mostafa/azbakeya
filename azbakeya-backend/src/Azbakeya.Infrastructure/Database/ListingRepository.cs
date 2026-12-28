using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class ListingRepository : IListingRepository
{
    private const string SelectColumns = """
        l.id AS Id, l.seller_id AS SellerId, l.seller_type AS SellerType, l.book_edition_id AS BookEditionId,
        l.title AS Title, l.author_text AS AuthorText, l.isbn_13 AS Isbn13, l.language AS Language,
        l.genre_id AS GenreId, l.governorate_id AS GovernorateId, l.district_id AS DistrictId,
        l.listing_type AS ListingType, l.condition AS Condition, l.description AS Description,
        l.publisher AS Publisher, l.edition AS Edition, l.page_count AS PageCount,
        l.publication_year AS PublicationYear,
        l.catalog_no AS CatalogNo, l.cover_plate_tone AS CoverPlateTone,
        l.price_egp AS PriceEgp, l.quantity AS Quantity, l.cover_url AS CoverUrl,
        l.branch_id AS BranchId,
        l.source_method AS SourceMethod, l.status AS Status, l.created_at AS CreatedAt,
        l.updated_at AS UpdatedAt, l.expires_at AS ExpiresAt, l.sold_at AS SoldAt,
        -- The two numbers the page shows beside a listing, counted from the rows that record them
        -- rather than kept as columns that something has to remember to update. Both indexes are on
        -- the listing id, so this is two index lookups per row.
        (select count(*) from catalog.favorites f where f.listing_id = l.id) AS FavoriteCount,
        (select coalesce(sum(v.views), 0) from catalog.listing_daily_views v where v.listing_id = l.id)
            AS ViewCount,
        l.whatsapp_number AS WhatsappNumber, l.facebook_url AS FacebookUrl,
        -- A shop's own name and address, for the line under the book's title. Both are null for an
        -- individual seller, who is shown with nothing under the title.
        case when l.seller_type = 'BOOKSTORE'
             then (select bp.store_name from auth.bookstore_profiles bp where bp.user_id = l.seller_id)
        end AS SellerName,
        case when l.seller_type = 'BOOKSTORE'
             then (select bp.slug from auth.bookstore_profiles bp where bp.user_id = l.seller_id)
        end AS SellerSlug,
        -- A shop on a live plan that includes promotion. Read from the subscription, so it stops
        -- the moment the plan ends rather than needing anything to switch it off.
        exists (
            select 1
              from ads.subscriptions s
              join ads.plans p on p.id = s.plan_id
             where s.store_user_id = l.seller_id
               and s.status = 'ACTIVE'
               and s.ends_at > now()
               and coalesce((p.features ->> 'promoted')::boolean, false)
        ) AS Promoted
        """;

    /// <summary>
    /// What "complete" means, in one boolean expression: the eight fields a seller chooses to fill.
    /// Everything else a listing needs is required by the schema (title, genre, place, condition,
    /// listing type, price), so those separate nothing and are not here. Blank text is not a value.
    /// The database carries no column for this: it is a property of the row, not something to keep
    /// in step, and one expression is one place to change it.
    /// </summary>
    private const string CompleteListing = """
        (l.author_text is not null and btrim(l.author_text) <> '')
        and (l.description is not null and btrim(l.description) <> '')
        and (l.cover_url is not null and btrim(l.cover_url) <> '')
        and l.isbn_13 is not null
        and (l.publisher is not null and btrim(l.publisher) <> '')
        and l.page_count is not null
        and l.publication_year is not null
        and (l.edition is not null and btrim(l.edition) <> '')
        """;

    private readonly IDbConnectionFactory _factory;

    public ListingRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<Listing?> GetByIdAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleOrDefaultAsync<ListingRow>(
            $"select {SelectColumns} from catalog.listings l where l.id = @id and l.deleted_at is null", new { id });
        return row?.ToDomain();
    }

    public async Task<ListingPage> SearchAsync(ListingQuery query, CancellationToken ct)
    {
        var (where, parameters) = BuildFilter(query);
        parameters.Add("take", query.PageSize);
        parameters.Add("skip", (query.Page - 1) * query.PageSize);

        var orderBy = query.Sort switch
        {
            SortOrder.OLDEST => "l.created_at asc",
            SortOrder.PRICE_ASC => "l.price_egp asc nulls last",
            SortOrder.PRICE_DESC => "l.price_egp desc nulls last",
            SortOrder.PAGES_ASC => "l.page_count asc nulls last",
            SortOrder.PAGES_DESC => "l.page_count desc nulls last",
            SortOrder.PUBLISHED_ASC => "l.publication_year asc nulls last",
            SortOrder.PUBLISHED_DESC => "l.publication_year desc nulls last",
            _ => "l.created_at desc"
        };

        // Promoted books come first, and only that: nothing is added, nothing is hidden. Then the
        // partition: a listing that carries its details comes before one that carries only a title, a
        // price and a photo, and the reader's order applies inside each group. It is a partition and
        // not a tiebreaker, which is what Eyad asked for: an expensive complete book outranks a cheap
        // thin one under a price sort.
        //
        // nulls last is written on every key because PostgreSQL puts nulls FIRST under desc by
        // default: without it, every listing with no price floats to the top of a descending price
        // list, and a missing value is not the cheapest price or the newest publication.
        //
        // created_at and id close the order, so two listings that tie on everything cannot swap
        // between pages and a reader cannot see the same book twice or miss one.
        orderBy = $"Promoted desc, ({CompleteListing}) desc, {orderBy}, l.created_at desc, l.id asc";

        using var db = await _factory.OpenAsync(ct);
        var total = await db.ExecuteScalarAsync<int>($"select count(*) from catalog.listings l where {where}", parameters);
        var rows = await db.QueryAsync<ListingRow>(
            $"select {SelectColumns} from catalog.listings l where {where} order by {orderBy} limit @take offset @skip",
            parameters);

        return new ListingPage(rows.Select(r => r.ToDomain()).ToList(), total);
    }

    public async Task<ListingPage> ListBySellerAsync(Guid sellerId, int page, int pageSize, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var total = await db.ExecuteScalarAsync<int>(
            "select count(*) from catalog.listings l where l.seller_id = @sellerId and l.deleted_at is null", new { sellerId });
        var rows = await db.QueryAsync<ListingRow>(
            $"select {SelectColumns} from catalog.listings l where l.seller_id = @sellerId and l.deleted_at is null " +
            "order by l.created_at desc limit @take offset @skip",
            new { sellerId, take = pageSize, skip = (page - 1) * pageSize });
        return new ListingPage(rows.Select(r => r.ToDomain()).ToList(), total);
    }

    public async Task<bool> HasActiveListingAsync(Guid sellerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select exists (select 1 from catalog.listings where seller_id = @sellerId and status = 'ACTIVE')",
            new { sellerId });
    }

    public async Task<IReadOnlyList<GenreCount>> GenreCountsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<GenreCount>("""
            select genre_id as GenreId, count(*)::int as Count
              from catalog.listings
             where status = 'ACTIVE'
             group by genre_id
            """);
        return rows.ToList();
    }

    public async Task<Listing> CreateAsync(NewListing listing, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var row = await db.QuerySingleAsync<ListingRow>("""
            insert into catalog.listings
                (seller_id, seller_type, book_edition_id, title, author_text, isbn_13, language, genre_id,
                 governorate_id, district_id, listing_type, condition, description, publisher, edition,
                 page_count, publication_year, price_egp, quantity, cover_url, branch_id, source_method,
                 status, whatsapp_number, facebook_url)
            values
                (@SellerId, @SellerType, @BookEditionId, @Title, @AuthorText, @Isbn13, @Language, @GenreId,
                 @GovernorateId, @DistrictId, @ListingType, @Condition, @Description, @Publisher, @Edition,
                 @PageCount, @PublicationYear, @PriceEgp, @Quantity, @CoverUrl, @BranchId, @SourceMethod,
                 @Status, @WhatsappNumber, @FacebookUrl)
            returning id as Id, seller_id as SellerId, seller_type as SellerType, book_edition_id as BookEditionId,
                      title as Title, author_text as AuthorText, isbn_13 as Isbn13, language as Language,
                      genre_id as GenreId, governorate_id as GovernorateId, district_id as DistrictId,
                      listing_type as ListingType, condition as Condition, description as Description,
                      publisher as Publisher, edition as Edition, page_count as PageCount,
                      publication_year as PublicationYear,
                      catalog_no as CatalogNo, cover_plate_tone as CoverPlateTone,
                      price_egp as PriceEgp, quantity as Quantity, cover_url as CoverUrl,
                      whatsapp_number as WhatsappNumber, facebook_url as FacebookUrl,
                      branch_id as BranchId,
                      source_method as SourceMethod, status as Status, created_at as CreatedAt,
                      updated_at as UpdatedAt, expires_at as ExpiresAt, sold_at as SoldAt
            """, new
        {
            listing.SellerId,
            SellerType = listing.SellerType.ToString(),
            listing.BookEditionId,
            listing.Title,
            listing.AuthorText,
            listing.Isbn13,
            listing.Language,
            listing.GenreId,
            listing.GovernorateId,
            listing.DistrictId,
            ListingType = listing.ListingType.ToString(),
            Condition = listing.Condition.ToString(),
            listing.Description,
            listing.Publisher,
            listing.Edition,
            listing.PageCount,
            listing.PublicationYear,
            listing.PriceEgp,
            listing.Quantity,
            listing.CoverUrl,
            listing.BranchId,
            listing.WhatsappNumber,
            listing.FacebookUrl,
            SourceMethod = listing.SourceMethod.ToString(),
            Status = listing.Status.ToString()
        });

        return row.ToDomain();
    }

    public async Task<IReadOnlyList<Guid>> CreateManyAsync(IReadOnlyList<NewListing> listings, CancellationToken ct)
    {
        if (listings.Count == 0) return Array.Empty<Guid>();

        using var db = await _factory.OpenAsync(ct);
        using var tx = db.BeginTransaction();

        var ids = new List<Guid>(listings.Count);
        foreach (var listing in listings)
        {
            // One statement per row inside ONE transaction: a failure anywhere rolls the sheet back,
            // so a bad row can never leave half a sheet imported.
            var id = await db.ExecuteScalarAsync<Guid>("""
                insert into catalog.listings
                    (seller_id, seller_type, title, author_text, isbn_13, language, genre_id,
                     governorate_id, district_id, listing_type, condition, description, publisher, edition,
                     page_count, price_egp, quantity, cover_url, branch_id, source_method, status,
                 whatsapp_number, facebook_url)
                values
                    (@SellerId, @SellerType, @Title, @AuthorText, @Isbn13, @Language, @GenreId,
                     @GovernorateId, @DistrictId, @ListingType, @Condition, @Description, @Publisher, @Edition,
                     @PageCount, @PriceEgp, @Quantity, @CoverUrl, @BranchId, @SourceMethod, @Status,
                 @WhatsappNumber, @FacebookUrl)
                returning id
                """, new
            {
                listing.SellerId,
                SellerType = listing.SellerType.ToString(),
                listing.Title,
                listing.AuthorText,
                listing.Isbn13,
                listing.Language,
                listing.GenreId,
                listing.GovernorateId,
                listing.DistrictId,
                ListingType = listing.ListingType.ToString(),
                Condition = listing.Condition.ToString(),
                listing.Description,
                listing.Publisher,
                listing.Edition,
                listing.PageCount,
                listing.PriceEgp,
                listing.Quantity,
                listing.CoverUrl,
                listing.BranchId,
                listing.WhatsappNumber,
                listing.FacebookUrl,
                SourceMethod = listing.SourceMethod.ToString(),
                Status = listing.Status.ToString()
            }, tx);

            ids.Add(id);
        }

        tx.Commit();
        return ids;
    }

    public async Task<Guid> RecordBulkImportAsync(Guid sellerId, string accountType, int rowCount, int imported, int failed, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<Guid>("""
            insert into catalog.bulk_import_jobs
                (bookstore_user_id, file_url, status, total_rows, row_count, imported_count, failed_count,
                 account_type, finished_at)
            values
                (@sellerId, null, @status, @rowCount, @rowCount, @imported, @failed, @accountType, now())
            returning id
            """, new
        {
            sellerId,
            status = failed > 0 ? "FAILED" : "DONE",
            rowCount,
            imported,
            failed,
            accountType
        });
    }

    public async Task<bool> UpdateAsync(Guid id, Guid sellerId, ListingPatch patch, CancellationToken ct)
    {
        var sets = new List<string>();
        var p = new DynamicParameters();
        p.Add("id", id);
        p.Add("sellerId", sellerId);

        void Add(string column, string parameter, object? value)
        {
            sets.Add($"{column} = @{parameter}");
            p.Add(parameter, value);
        }

        if (patch.Title is not null) Add("title", "title", patch.Title);
        if (patch.AuthorText is not null) Add("author_text", "authorText", patch.AuthorText);
        if (patch.Isbn13 is not null) Add("isbn_13", "isbn13", patch.Isbn13);
        if (patch.Language is not null) Add("language", "language", patch.Language);
        if (patch.GenreId is not null) Add("genre_id", "genreId", patch.GenreId);
        if (patch.GovernorateId is not null) Add("governorate_id", "governorateId", patch.GovernorateId);
        if (patch.DistrictId is not null) Add("district_id", "districtId", patch.DistrictId);
        if (patch.ListingType is not null) Add("listing_type", "listingType", patch.ListingType.Value.ToString());
        if (patch.Condition is not null) Add("condition", "condition", patch.Condition.Value.ToString());
        if (patch.Description is not null) Add("description", "description", patch.Description);
        if (patch.Publisher is not null) Add("publisher", "publisher", patch.Publisher);
        if (patch.Edition is not null) Add("edition", "edition", patch.Edition);
        if (patch.PageCount is not null) Add("page_count", "pageCount", patch.PageCount);
        if (patch.PublicationYear is not null) Add("publication_year", "publicationYear", patch.PublicationYear);
        if (patch.PriceEgp is not null) Add("price_egp", "priceEgp", patch.PriceEgp);
        if (patch.Quantity is not null) Add("quantity", "quantity", patch.Quantity);
        if (patch.CoverUrl is not null) Add("cover_url", "coverUrl", patch.CoverUrl);
        if (patch.WhatsappNumber is not null) Add("whatsapp_number", "whatsappNumber", patch.WhatsappNumber);
        if (patch.FacebookUrl is not null) Add("facebook_url", "facebookUrl", patch.FacebookUrl);

        if (sets.Count == 0) return false;

        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync(
            $"update catalog.listings set {string.Join(", ", sets)} where id = @id and seller_id = @sellerId", p);
        return affected > 0;
    }

    public async Task<bool> UpdateStatusAsync(Guid id, Guid sellerId, ListingStatus status, DateTimeOffset? soldAt, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync("""
            update catalog.listings
               set status = @status, sold_at = @soldAt
             where id = @id and seller_id = @sellerId
            """, new { id, sellerId, status = status.ToString(), soldAt });
        return affected > 0;
    }

    public async Task<IReadOnlyList<ListingPhoto>> GetPhotosAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<ListingPhoto>("""
            select id as Id, listing_id as ListingId, image_url as ImageUrl, sort_order as SortOrder
              from catalog.listing_photos where listing_id = @listingId order by sort_order, id
            """, new { listingId });
        return rows.ToList();
    }

    public async Task<int> CountPhotosAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<int>(
            "select count(*) from catalog.listing_photos where listing_id = @listingId", new { listingId });
    }

    public async Task<ListingPhoto> AddPhotoAsync(Guid listingId, string imageUrl, short sortOrder, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<ListingPhoto>("""
            insert into catalog.listing_photos (listing_id, image_url, sort_order)
            values (@listingId, @imageUrl, @sortOrder)
            returning id as Id, listing_id as ListingId, image_url as ImageUrl, sort_order as SortOrder
            """, new { listingId, imageUrl, sortOrder });
    }

    public async Task<bool> DeletePhotoAsync(Guid listingId, Guid photoId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var affected = await db.ExecuteAsync(
            "delete from catalog.listing_photos where id = @photoId and listing_id = @listingId",
            new { photoId, listingId });
        return affected > 0;
    }

    public async Task SetCoverAsync(Guid listingId, string? imageUrl, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("update catalog.listings set cover_url = @imageUrl where id = @listingId",
            new { listingId, imageUrl });
    }

    public async Task<bool> IsCoverMissingAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select coalesce(cover_url is null, false) from catalog.listings where id = @listingId", new { listingId });
    }

    public async Task<bool> TryRecordViewAsync(Guid listingId, string viewerKey, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // One statement: the day's counter moves only if this viewer is new for this listing today.
        var counted = await db.ExecuteScalarAsync<int>("""
            with seen as (
                insert into catalog.listing_viewers (listing_id, day, viewer_key)
                values (@listingId, (now() at time zone 'utc')::date, @viewerKey)
                on conflict do nothing
                returning 1
            ), counted as (
                insert into catalog.listing_daily_views (listing_id, day, views)
                select @listingId, (now() at time zone 'utc')::date, 1 from seen
                on conflict (listing_id, day) do update set views = catalog.listing_daily_views.views + 1
                returning 1
            )
            select count(*) from counted
            """, new { listingId, viewerKey });
        return counted > 0;
    }

    public async Task IncrementDailyViewAsync(Guid listingId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into catalog.listing_daily_views (listing_id, day, views)
            values (@listingId, (now() at time zone 'utc')::date, 1)
            on conflict (listing_id, day) do update set views = catalog.listing_daily_views.views + 1
            """, new { listingId });
    }

    public async Task<IReadOnlyList<ListingNumbers>> SellerNumbersAsync(Guid sellerId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // Two index lookups per listing, the same shape as the counts the catalogue already reads.
        var rows = await db.QueryAsync<ListingNumbers>(@"
            select l.id AS ListingId, l.title AS Title,
                   (select coalesce(sum(v.views), 0) from catalog.listing_daily_views v
                     where v.listing_id = l.id)::int AS Views,
                   (select count(*) from chat.external_contact_clicks c
                     where c.listing_id = l.id)::int AS Contacts
              from catalog.listings l
             where l.seller_id = @sellerId and l.deleted_at is null
             order by Views desc, l.created_at desc", new { sellerId });
        return rows.ToList();
    }

    public async Task RecordContactClickAsync(Guid listingId, Guid sellerId, Guid viewerId, string channel,
        CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        await db.ExecuteAsync("""
            insert into chat.external_contact_clicks (listing_id, seller_id, viewer_id, channel)
            values (@listingId, @sellerId, @viewerId, @channel)
            """, new { listingId, sellerId, viewerId, channel });
    }

    private static (string Where, DynamicParameters Parameters) BuildFilter(ListingQuery query)
    {
        // A deleted listing is gone from every surface, Browse included.
        var clauses = new List<string> { "l.status = 'ACTIVE'", "l.deleted_at is null" };
        var p = new DynamicParameters();

        if (!string.IsNullOrWhiteSpace(query.Text))
        {
            // Prefix matching alone found nothing when a reader typed a word from the middle of a
            // title: "ياسمين" missed "غربة الياسمين" because the token is the whole word. The
            // substring test runs over the same normalised text, so alef forms still match. The
            // catalogue is small enough to scan; a pg_trgm index on core.normalize_ar(title) is the
            // follow-up if it ever is not.
            clauses.Add("(l.search_vector @@ core.to_prefix_tsquery(@text)"
                + " or core.normalize_ar(l.title) like '%' || core.normalize_ar(@contains) || '%' escape '\\'"
                + " or core.normalize_ar(coalesce(l.author_text, '')) like '%' || core.normalize_ar(@contains) || '%' escape '\\')");
            p.Add("text", query.Text);
            // A reader who types % or _ is looking for that character, not asking for every row.
            p.Add("contains", query.Text.Trim().Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_"));
        }

        if (query.SellerId is { } sellerId) { clauses.Add("l.seller_id = @sellerId"); p.Add("sellerId", sellerId); }
        if (query.GenreId is { } genreId) { clauses.Add("l.genre_id = @genreId"); p.Add("genreId", genreId); }
        if (query.GovernorateId is { } gov) { clauses.Add("l.governorate_id = @governorateId"); p.Add("governorateId", gov); }
        if (query.DistrictId is { } district) { clauses.Add("l.district_id = @districtId"); p.Add("districtId", district); }
        if (!string.IsNullOrWhiteSpace(query.Language)) { clauses.Add("l.language = @language"); p.Add("language", query.Language); }
        if (query.Condition is { } condition) { clauses.Add("l.condition = @condition"); p.Add("condition", condition.ToString()); }
        if (query.ListingType is { } listingType)
        {
            clauses.Add("(l.listing_type = @listingType or l.listing_type = 'BOTH')");
            p.Add("listingType", listingType.ToString());
        }
        if (query.SellerType is { } sellerType) { clauses.Add("l.seller_type = @sellerType"); p.Add("sellerType", sellerType.ToString()); }
        if (query.MinPrice is { } minPrice) { clauses.Add("l.price_egp >= @minPrice"); p.Add("minPrice", minPrice); }
        if (query.MaxPrice is { } maxPrice) { clauses.Add("l.price_egp <= @maxPrice"); p.Add("maxPrice", maxPrice); }

        return (string.Join(" and ", clauses), p);
    }

    private sealed class ListingRow
    {
        public Guid Id { get; init; }
        public Guid SellerId { get; init; }
        public string SellerType { get; init; } = "INDIVIDUAL";
        public Guid? BookEditionId { get; init; }
        public string Title { get; init; } = string.Empty;
        public string? AuthorText { get; init; }
        public string? Isbn13 { get; init; }
        public string Language { get; init; } = "ar";
        public short GenreId { get; init; }
        public short GovernorateId { get; init; }
        public short DistrictId { get; init; }
        public string ListingType { get; init; } = "SALE";
        public string Condition { get; init; } = "GOOD";
        public string? Description { get; init; }
        public string? Publisher { get; init; }
        public string? Edition { get; init; }
        public int? PageCount { get; init; }
        public short? PublicationYear { get; init; }
        public long CatalogNo { get; init; }
        public string? CoverPlateTone { get; init; }
        public decimal? PriceEgp { get; init; }
        public int Quantity { get; init; }
        public string? CoverUrl { get; init; }
        public Guid? BranchId { get; init; }
        public string SourceMethod { get; init; } = "PHOTO_MANUAL";
        public string Status { get; init; } = "DRAFT";
        public DateTimeOffset CreatedAt { get; init; }
        public DateTimeOffset UpdatedAt { get; init; }
        public DateTimeOffset? ExpiresAt { get; init; }
        public DateTimeOffset? SoldAt { get; init; }
        public string? WhatsappNumber { get; init; }
        public string? SellerName { get; init; }
        public string? SellerSlug { get; init; }
        public string? FacebookUrl { get; init; }
        public int FavoriteCount { get; init; }
        public int ViewCount { get; init; }
        public bool Promoted { get; init; }

        public Listing ToDomain() => new()
        {
            Id = Id,
            SellerId = SellerId,
            SellerType = Enum.Parse<SellerType>(SellerType),
            SellerName = SellerName,
            SellerSlug = SellerSlug,
            BookEditionId = BookEditionId,
            Title = Title,
            AuthorText = AuthorText,
            Isbn13 = Isbn13,
            Language = Language,
            GenreId = GenreId,
            GovernorateId = GovernorateId,
            DistrictId = DistrictId,
            ListingType = Enum.Parse<ListingType>(ListingType),
            Condition = Enum.Parse<ListingCondition>(Condition),
            Description = Description,
            Publisher = Publisher,
            Edition = Edition,
            PageCount = PageCount,
            PublicationYear = PublicationYear,
            CatalogNo = CatalogNo,
            CoverPlateTone = CoverPlateTone,
            PriceEgp = PriceEgp,
            Quantity = Quantity,
            CoverUrl = CoverUrl,
            BranchId = BranchId,
            SourceMethod = Enum.Parse<SourceMethod>(SourceMethod),
            Status = Enum.Parse<ListingStatus>(Status),
            CreatedAt = CreatedAt,
            UpdatedAt = UpdatedAt,
            ExpiresAt = ExpiresAt,
            SoldAt = SoldAt,
            WhatsappNumber = WhatsappNumber,
            FacebookUrl = FacebookUrl,
            FavoriteCount = FavoriteCount,
            ViewCount = ViewCount,
            Promoted = Promoted
        };
    }
}
