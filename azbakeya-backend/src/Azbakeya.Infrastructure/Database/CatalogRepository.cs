using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class CatalogRepository : ICatalogRepository
{
    private const string EditionColumns = """
        id AS Id, master_book_id AS MasterBookId, isbn_13 AS Isbn13, publisher AS Publisher,
        language AS Language, publication_year AS PublicationYear, cover_format AS CoverFormat,
        cover_image_url AS CoverImageUrl, source AS Source
        """;

    private readonly IDbConnectionFactory _factory;

    public CatalogRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<IReadOnlyList<Genre>> GetGenresAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        // Ordered by the taxonomy's own editorial rank, not by id: this is the order the browse
        // filter and the category strip present, so the client never re-sorts what it is given.
        var rows = await db.QueryAsync<Genre>(
            """
            select id as Id, slug as Slug, name_en as NameEn, name_ar as NameAr,
                   importance_rank as ImportanceRank
              from catalog.genres
             order by importance_rank, id
            """);
        return rows.ToList();
    }

    public async Task<bool> GenreExistsAsync(short genreId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>("select exists(select 1 from catalog.genres where id = @genreId)",
            new { genreId });
    }

    public async Task<IReadOnlyList<MasterBook>> SearchMasterBooksAsync(string? query, int limit, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<MasterBook>("""
            select id as Id, title_en as TitleEn, title_ar as TitleAr, title_normalized as TitleNormalized,
                   genre_id as GenreId, description as Description
              from catalog.master_books
             where @q is null or title_normalized like '%' || core.normalize_ar(@q) || '%'
             order by title_normalized
             limit @limit
            """, new { q = string.IsNullOrWhiteSpace(query) ? null : query.Trim(), limit });
        return rows.ToList();
    }

    public async Task<MasterBook?> GetMasterBookAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<MasterBook>("""
            select id as Id, title_en as TitleEn, title_ar as TitleAr, title_normalized as TitleNormalized,
                   genre_id as GenreId, description as Description
              from catalog.master_books where id = @id
            """, new { id });
    }

    public async Task<MasterBook> CreateMasterBookAsync(NewMasterBook book, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<MasterBook>("""
            insert into catalog.master_books (title_en, title_ar, title_normalized, genre_id, description)
            values (@TitleEn, @TitleAr, core.normalize_ar(@TitleNormalized), @GenreId, @Description)
            returning id as Id, title_en as TitleEn, title_ar as TitleAr, title_normalized as TitleNormalized,
                      genre_id as GenreId, description as Description
            """, book);
    }

    public async Task<BookEdition?> GetEditionAsync(Guid id, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<BookEdition>(
            $"select {EditionColumns} from catalog.book_editions where id = @id", new { id });
    }

    public async Task<BookEdition?> FindEditionByIsbnAsync(string isbn13, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleOrDefaultAsync<BookEdition>(
            $"select {EditionColumns} from catalog.book_editions where isbn_13 = @isbn13", new { isbn13 });
    }

    public async Task<BookEdition> CreateEditionAsync(NewBookEdition edition, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.QuerySingleAsync<BookEdition>($"""
            insert into catalog.book_editions
                (master_book_id, isbn_13, publisher, language, publication_year, cover_format, cover_image_url, source)
            values (@MasterBookId, @Isbn13, @Publisher, @Language, @PublicationYear, @CoverFormat, @CoverImageUrl, @Source)
            returning {EditionColumns}
            """, edition);
    }

    public async Task<IReadOnlyList<BookEdition>> GetEditionsAsync(Guid masterBookId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<BookEdition>(
            $"select {EditionColumns} from catalog.book_editions where master_book_id = @masterBookId order by created_at",
            new { masterBookId });
        return rows.ToList();
    }
}
