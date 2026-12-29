using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Azbakeya.Domain.Users;
using Microsoft.Extensions.Configuration;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// One row of a sheet, exactly as the browser parsed it. Everything is a string because that is
/// what a CSV cell is; turning it into a listing is this module's job, not the browser's.
/// </summary>
public sealed record BulkRow(
    int Line,
    string? Title,
    string? Author,
    string? Publisher,
    string? Condition,
    string? Price,
    string? Genre,
    string? Isbn,
    string? Copies,
    string? PageCount,
    string? CoverUrl,
    string? Governorate,
    string? District,
    string? Language,
    string? Branch);

public sealed record BulkRowProblem(string Field, string Message);

public sealed record BulkRowReport(
    int Line,
    bool Ok,
    string? Title,
    string? Genre,
    string? Condition,
    string? Price,
    string? Isbn,
    IReadOnlyList<BulkRowProblem> Problems);

public sealed record BulkCapacity(int? Cap, int Used, int Remaining, int Requested, bool Exceeded);

public sealed record BulkReport(
    int Total,
    int Valid,
    int Invalid,
    IReadOnlyList<BulkRowReport> Rows,
    BulkCapacity Capacity,
    IReadOnlyList<string> SheetProblems);

public sealed record BulkCommitResult(Guid JobId, int Created);

/// <summary>
/// The sheet importer.
///
/// Preview and commit run the SAME method: the browser's rows are parsed and checked against the
/// same <see cref="ListingValidator"/> the single-listing form uses, so the two cannot drift. The
/// preview writes nothing. The commit re-validates from scratch (a preview is not a promise),
/// refuses the whole sheet if any row would fail, and then inserts every row in one transaction.
/// </summary>
public sealed class BulkImportService
{
    /// <summary>One sheet, one request. A bigger list belongs in several sheets.</summary>
    public const int MaxRows = 500;

    private readonly IListingRepository _listings;
    private readonly ICatalogRepository _catalog;
    private readonly ILocationRepository _locations;
    private readonly IBookstoreRepository _bookstores;
    private readonly IConfiguration _config;
    private readonly IObjectStorage _storage;
    private readonly IOutboxWriter _outbox;

    public BulkImportService(
        IListingRepository listings,
        ICatalogRepository catalog,
        ILocationRepository locations,
        IBookstoreRepository bookstores,
        IConfiguration config,
        IObjectStorage storage,
        IOutboxWriter outbox)
    {
        _listings = listings;
        _catalog = catalog;
        _locations = locations;
        _bookstores = bookstores;
        _config = config;
        _storage = storage;
        _outbox = outbox;
    }

    public async Task<BulkReport> ValidateAsync(Guid sellerId, string accountType,
        IReadOnlyList<BulkRow> rows, CancellationToken ct)
    {
        var sheetProblems = new List<string>();

        if (rows.Count == 0) sheetProblems.Add("The sheet has no rows.");
        if (rows.Count > MaxRows)
            sheetProblems.Add($"One sheet can hold {MaxRows} rows. This one has {rows.Count}: split it.");

        var genres = await _catalog.GetGenresAsync(ct);
        var governorates = await _locations.GetGovernoratesAsync(ct);
        var districts = await _locations.GetAllDistrictsAsync(ct);
        IReadOnlyList<BookstoreBranch> branches = accountType == "BOOKSTORE"
            ? await _bookstores.GetBranchesAsync(sellerId, ct)
            : Array.Empty<BookstoreBranch>();

        var seenIsbn = new Dictionary<string, int>(StringComparer.Ordinal);
        var reports = new List<BulkRowReport>(rows.Count);

        foreach (var row in rows)
        {
            var problems = new List<BulkRowProblem>();
            void Fail(string field, string message) => problems.Add(new BulkRowProblem(field, message));

            // ---- the fields a machine has to read out of a cell
            var condition = ParseCondition(row.Condition);
            if (condition is null) Fail("condition", "Condition must be New, Like New, Good or Acceptable.");

            var price = ParsePrice(row.Price);
            if (price is null && !string.IsNullOrWhiteSpace(row.Price))
                Fail("price", "The price has to be a number in EGP, for example 120 or 120.50.");

            var copies = ParseCount(row.Copies);
            if (copies is null) Fail("copies", "Copies has to be a whole number, 1 or more.");

            var isbn = ParseIsbn(row.Isbn);
            if (isbn is null && !string.IsNullOrWhiteSpace(row.Isbn))
                Fail("isbn", "That ISBN is not valid: 13 digits with a correct check digit, or a valid ISBN-10.");

            var genre = ResolveGenre(row.Genre, genres);
            if (genre is null)
                Fail("genre", string.IsNullOrWhiteSpace(row.Genre)
                    ? "Choose a genre from the list."
                    : $"\"{row.Genre}\" is not one of the genres. Use one of the names in the template.");

            var governorate = ResolveGovernorate(row.Governorate, governorates);
            if (governorate is null) Fail("governorate", "That governorate is not in the list.");

            var district = governorate is null
                ? null
                : ResolveDistrict(row.District, governorate.Id, districts);
            if (governorate is not null && district is null) Fail("district", "That district is not in the governorate you named.");

            var language = ParseLanguage(row.Language);
            if (language is null) Fail("language", "Language must be Arabic, English, French or German (or empty for Arabic).");

            var pageCount = ParsePages(row.PageCount);
            if (!string.IsNullOrWhiteSpace(row.PageCount) && pageCount is null)
                Fail("page_count", "Pages must be a whole number, or left empty.");

            Guid? branchId = null;
            if (!string.IsNullOrWhiteSpace(row.Branch))
            {
                var branch = branches.FirstOrDefault(b =>
                    string.Equals(b.Label, row.Branch!.Trim(), StringComparison.OrdinalIgnoreCase));
                if (branch is null && accountType == "BOOKSTORE")
                    Fail("branch", "That branch is not one of your branches. Leave it empty or use a branch name from your store.");
                branchId = branch?.Id;
            }

            // ---- a duplicate ISBN inside one sheet is almost always a copy-paste slip
            if (isbn is not null)
            {
                if (seenIsbn.TryGetValue(isbn, out var firstLine))
                    Fail("isbn", $"This ISBN is already on line {firstLine} of the sheet.");
                else
                    seenIsbn[isbn] = row.Line;
            }

            // ---- the same rules the single-listing form applies
            var draft = new ListingValidator.Draft
            {
                Title = row.Title,
                AuthorText = row.Author,
                Publisher = row.Publisher,
                Edition = null,
                PageCount = pageCount,
                Isbn13 = isbn,
                Language = language ?? "ar",
                GenreId = genre?.Id ?? 0,
                GovernorateId = governorate?.Id ?? 0,
                DistrictId = district?.Id ?? 0,
                ListingType = nameof(ListingType.SALE),
                Condition = condition?.ToString(),
                Description = null,
                CoverUrl = row.CoverUrl,
                PriceEgp = price,
                Quantity = copies ?? 0,
                SourceMethod = nameof(SourceMethod.EXCEL_IMPORT),
                Status = nameof(ListingStatus.ACTIVE)
            };

            foreach (var (field, messages) in ListingValidator.Validate(draft))
            {
                if (messages.Length > 0) Fail(field, messages[0]);
            }

            // A cover that names our own storage must name an object that is there, for the same
            // reason the single form checks it: a URL for a photo that never landed is a card that
            // shows nothing. A cover on another host, such as Open Library, is only linked to.
            if (NullIfBlank(row.CoverUrl) is { } cover
                && _storage.IsConfigured
                && _storage.ObjectKeyFromUrl(cover) is { } coverKey
                && await _storage.StatAsync(coverKey, ct) is null)
            {
                Fail("cover", "That photo did not finish uploading. Add it again, or leave the cell empty.");
            }

            var ok = problems.Count == 0;

            reports.Add(new BulkRowReport(
                row.Line,
                ok,
                NullIfBlank(row.Title),
                genre?.NameEn ?? NullIfBlank(row.Genre),
                condition?.ToString() ?? NullIfBlank(row.Condition),
                price is null ? NullIfBlank(row.Price) : price.Value.ToString("0.##"),
                isbn,
                problems));
        }

        var capacity = await CapacityAsync(sellerId, accountType, reports.Count(r => r.Ok), ct);

        return new BulkReport(rows.Count, reports.Count(r => r.Ok), reports.Count(r => !r.Ok),
            reports, capacity, sheetProblems);
    }

    public async Task<(BulkReport Report, BulkCommitResult? Committed)> CommitAsync(
        Guid sellerId, string accountType, IReadOnlyList<BulkRow> rows, CancellationToken ct)
    {
        var report = await ValidateAsync(sellerId, accountType, rows, ct);

        // Nothing is created unless every row is clean: a half-imported sheet is worse than a
        // refused one, because the seller cannot tell which rows landed.
        if (report.Invalid > 0 || report.SheetProblems.Count > 0) return (report, null);
        if (report.Capacity.Exceeded) return (report, null);
        if (report.Valid == 0) return (report, null);

        // Rebuilt here rather than carried from the report, so the insert uses exactly what was
        // validated in this request and nothing a client sent back.
        var listings = await BuildAsync(sellerId, accountType, rows, ct);
        var ids = await _listings.CreateManyAsync(listings, ct);

        Guid jobId = Guid.Empty;
        try
        {
            jobId = await _listings.RecordBulkImportAsync(
                sellerId, accountType, rows.Count, ids.Count, 0, ct);
        }
        catch
        {
            // The listings are already committed; a missing audit row must not fail the import.
        }

        // The shop's followers hear about the batch once, not once per row: a sheet of forty-five
        // books is one shelf arriving, and forty-five pushes for it is how a reader ends up turning
        // the notice off. The event is written, not sent: the worker fans it out, so an import of
        // five hundred books answers as soon as the rows are in.
        try
        {
            await _outbox.PublishAsync(OutboxEventTypes.ListingsImported, "bookstore", sellerId,
                new { sellerId, count = ids.Count }, ct);
        }
        catch
        {
            // The books are on the shelf; the notice is a courtesy and is not retried.
        }

        return (report, new BulkCommitResult(jobId, ids.Count));
    }

    private async Task<IReadOnlyList<NewListing>> BuildAsync(Guid sellerId, string accountType,
        IReadOnlyList<BulkRow> rows, CancellationToken ct)
    {
        // ValidateAsync already built the same list; rebuilding it keeps this method's contract
        // simple and makes it impossible to import something the validator did not see.
        var genres = await _catalog.GetGenresAsync(ct);
        var governorates = await _locations.GetGovernoratesAsync(ct);
        var districts = await _locations.GetAllDistrictsAsync(ct);
        IReadOnlyList<BookstoreBranch> branches = accountType == "BOOKSTORE"
            ? await _bookstores.GetBranchesAsync(sellerId, ct)
            : Array.Empty<BookstoreBranch>();

        var listings = new List<NewListing>(rows.Count);
        foreach (var row in rows)
        {
            var genre = ResolveGenre(row.Genre, genres);
            var governorate = ResolveGovernorate(row.Governorate, governorates);
            var district = governorate is null ? null : ResolveDistrict(row.District, governorate.Id, districts);
            var condition = ParseCondition(row.Condition);
            var branch = string.IsNullOrWhiteSpace(row.Branch)
                ? null
                : branches.FirstOrDefault(b =>
                    string.Equals(b.Label, row.Branch!.Trim(), StringComparison.OrdinalIgnoreCase));

            if (genre is null || governorate is null || district is null || condition is null) continue;

            listings.Add(new NewListing
            {
                SellerId = sellerId,
                SellerType = AccountRoles.SellingType(accountType),
                Title = row.Title!.Trim(),
                AuthorText = NullIfBlank(row.Author),
                Isbn13 = ParseIsbn(row.Isbn),
                Language = ParseLanguage(row.Language) ?? "ar",
                GenreId = genre.Id,
                GovernorateId = governorate.Id,
                DistrictId = district.Id,
                ListingType = ListingType.SALE,
                Condition = condition.Value,
                Publisher = NullIfBlank(row.Publisher),
                PageCount = ParsePages(row.PageCount),
                CoverUrl = NullIfBlank(row.CoverUrl),
                PriceEgp = ParsePrice(row.Price),
                Quantity = ParseCount(row.Copies) ?? 1,
                BranchId = branch?.Id,
                SourceMethod = SourceMethod.EXCEL_IMPORT,
                Status = ListingStatus.ACTIVE
            });
        }

        return listings;
    }

    private async Task<BulkCapacity> CapacityAsync(Guid sellerId, string accountType, int requested, CancellationToken ct)
    {
        // There is no ceiling any more, here or on the create path: anyone who signs up can list
        // without a limit from the first day. The count of what the account already has is still
        // reported, because the report shows it beside the rows; the cap is always null, so nothing
        // on this path can refuse a sheet for being too big.
        var used = await _bookstores.CountActiveListingsAsync(sellerId, ct);
        return new BulkCapacity(null, used, -1, requested, false);
    }


    // ------------------------------------------------------------------ cell parsing

    private static string? NullIfBlank(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Arabic-Indic and Persian digits, and the Arabic decimal separator, become ASCII.</summary>
    private static string NormalizeDigits(string value)
    {
        var builder = new System.Text.StringBuilder(value.Length);
        foreach (var c in value)
        {
            builder.Append(c switch
            {
                >= '\u0660' and <= '\u0669' => (char)('0' + (c - '\u0660')),
                >= '\u06F0' and <= '\u06F9' => (char)('0' + (c - '\u06F0')),
                '\u066B' => '.',
                '\u066C' => ',',
                _ => c
            });
        }
        return builder.ToString();
    }

    private static ListingCondition? ParseCondition(string? raw)
    {
        var value = NullIfBlank(raw)?.ToLowerInvariant().Replace("_", " ").Replace("-", " ");
        if (value is null) return null;

        return value switch
        {
            "new" or "جديد" or "جديدة" => ListingCondition.NEW,
            "like new" or "like new " or "as new" or "كالجديد" or "كأنه جديد" or "زي الجديد" => ListingCondition.LIKE_NEW,
            "good" or "used" or "جيد" or "جيدة" or "مستعمل" => ListingCondition.GOOD,
            "acceptable" or "fair" or "poor" or "مقبول" or "مقبولة" => ListingCondition.ACCEPTABLE,
            _ => null
        };
    }

    /// <summary>"120", "120.50", "120 EGP", "١٢٠ جنيه", "1,200.00" all become a decimal.</summary>
    private static decimal? ParsePrice(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var text = NormalizeDigits(raw).Replace(",", string.Empty);
        var digits = new string(text.Where(c => char.IsAsciiDigit(c) || c == '.').ToArray());
        if (digits.Length == 0) return null;
        if (digits.Count(c => c == '.') > 1) return null;

        return decimal.TryParse(digits, System.Globalization.NumberStyles.Number,
            System.Globalization.CultureInfo.InvariantCulture, out var value)
            ? value
            : null;
    }

    /// <summary>
    /// The page count, which unlike copies has no sensible default: an empty cell stays empty and
    /// the listing says "Not stated", exactly as the single form does.
    /// </summary>
    private static int? ParsePages(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var digits = new string(NormalizeDigits(raw).Where(char.IsAsciiDigit).ToArray());
        return digits.Length > 0 && int.TryParse(digits, out var value) ? value : null;
    }

    private static int? ParseCount(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return 1;

        var digits = new string(NormalizeDigits(raw).Where(char.IsAsciiDigit).ToArray());
        if (digits.Length == 0) return null;
        if (!int.TryParse(digits, out var value)) return null;
        return value is < 1 or > 9999 ? null : value;
    }

    /// <summary>
    /// Accepts an ISBN-13, or an ISBN-10 which is converted to its ISBN-13 form. Public because the
    /// photo scan checks an ISBN the model read with exactly this rule, so a number that would be
    /// refused by the sheet import is cleared there too instead of failing later.
    /// </summary>
    public static string? ParseIsbn(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var clean = new string(raw.Where(c => char.IsAsciiDigit(c) || c is 'X' or 'x').ToArray()).ToUpperInvariant();
        if (clean.Length == 13)
            return ListingValidator.IsValidIsbn13(clean) ? clean : null;
        if (clean.Length != 10) return null;

        var sum = 0;
        for (var i = 0; i < 10; i++)
        {
            var digit = clean[i] == 'X' ? 10 : clean[i] - '0';
            sum += digit * (10 - i);
        }
        if (sum % 11 != 0) return null;

        var body = "978" + clean[..9];
        var total = 0;
        for (var i = 0; i < 12; i++) total += (body[i] - '0') * (i % 2 == 0 ? 1 : 3);
        return body + ((10 - total % 10) % 10);
    }

    private static Genre? ResolveGenre(string? raw, IReadOnlyList<Genre> genres)
    {
        var value = NullIfBlank(raw);
        if (value is null) return null;

        return genres.FirstOrDefault(g =>
                   string.Equals(g.Slug, value, StringComparison.OrdinalIgnoreCase))
               ?? genres.FirstOrDefault(g =>
                   string.Equals(g.NameEn, value, StringComparison.OrdinalIgnoreCase))
               ?? genres.FirstOrDefault(g => string.Equals(g.NameAr, value, StringComparison.Ordinal))
               ?? genres.FirstOrDefault(g =>
                   string.Equals(g.NameEn.Replace(" ", ""), value.Replace(" ", ""), StringComparison.OrdinalIgnoreCase));
    }

    private static Governorate? ResolveGovernorate(string? raw, IReadOnlyList<Governorate> governorates)
    {
        var value = NullIfBlank(raw);
        if (value is null) return null;

        // English first when the name is Latin, Arabic first when it is Arabic, and either way the
        // comparison tolerates the ways the same Arabic name can be written.
        return LocationNames.LooksArabic(value)
            ? LocationNames.Find(value, governorates, g => g.NameAr)
              ?? LocationNames.Find(value, governorates, g => g.NameEn)
            : LocationNames.Find(value, governorates, g => g.NameEn)
              ?? LocationNames.Find(value, governorates, g => g.NameAr);
    }

    private static District? ResolveDistrict(string? raw, short governorateId, IReadOnlyList<District> districts)
    {
        var value = NullIfBlank(raw);
        if (value is null) return null;

        var inGovernorate = districts.Where(d => d.GovernorateId == governorateId).ToList();
        return LocationNames.LooksArabic(value)
            ? LocationNames.Find(value, inGovernorate, d => d.NameAr)
              ?? LocationNames.Find(value, inGovernorate, d => d.NameEn)
            : LocationNames.Find(value, inGovernorate, d => d.NameEn)
              ?? LocationNames.Find(value, inGovernorate, d => d.NameAr);
    }

    private static string? ParseLanguage(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "ar";

        var value = raw.Trim().ToLowerInvariant();
        return value switch
        {
            "ar" or "arabic" or "عربي" or "العربية" => "ar",
            "en" or "english" or "إنجليزي" or "انجليزي" => "en",
            "fr" or "french" or "français" or "فرنسي" => "fr",
            "de" or "german" or "ألماني" or "الماني" => "de",
            "other" => "other",
            _ => null
        };
    }
}
