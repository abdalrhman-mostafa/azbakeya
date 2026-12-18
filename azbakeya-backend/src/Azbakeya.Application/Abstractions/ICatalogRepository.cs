using Azbakeya.Domain.Catalog;

namespace Azbakeya.Application.Abstractions;

public sealed record NewMasterBook(
    string? TitleEn, string? TitleAr, string TitleNormalized, short? GenreId, string? Description);

public sealed record NewBookEdition(
    Guid MasterBookId, string? Isbn13, string? Publisher, string Language,
    short? PublicationYear, string? CoverFormat, string? CoverImageUrl, string Source);

public interface ICatalogRepository
{
    Task<IReadOnlyList<Genre>> GetGenresAsync(CancellationToken ct);
    Task<bool> GenreExistsAsync(short genreId, CancellationToken ct);
    Task<IReadOnlyList<MasterBook>> SearchMasterBooksAsync(string? query, int limit, CancellationToken ct);
    Task<MasterBook?> GetMasterBookAsync(Guid id, CancellationToken ct);
    Task<MasterBook> CreateMasterBookAsync(NewMasterBook book, CancellationToken ct);
    Task<BookEdition?> GetEditionAsync(Guid id, CancellationToken ct);
    Task<BookEdition?> FindEditionByIsbnAsync(string isbn13, CancellationToken ct);
    Task<BookEdition> CreateEditionAsync(NewBookEdition edition, CancellationToken ct);
    Task<IReadOnlyList<BookEdition>> GetEditionsAsync(Guid masterBookId, CancellationToken ct);
}
