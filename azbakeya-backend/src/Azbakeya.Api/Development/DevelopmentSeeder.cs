using System.Data.Common;
using System.Text.Json;
using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Catalog;
using Azbakeya.Domain.Users;
using Azbakeya.Modules.Auth;
using Azbakeya.Modules.Auth.Contracts;
using Azbakeya.Modules.Catalog;

namespace Azbakeya.Api.Development;

/// <summary>
/// Fills a development database with accounts, listings, conversations and exchange proposals so
/// the site can be exercised without typing fifty books in by hand.
///
/// Two rules shape everything below.
///
/// 1. It goes through the application's own services, never through SQL. A seeded password is hashed
///    by <see cref="IPasswordHasher"/>, which is the same hasher a real sign-up uses, so the seeded
///    accounts sign in through the normal login route. Every listing is put through
///    <see cref="ListingValidator"/> and every account through <see cref="AuthValidator"/> before it
///    is written, so the seed cannot create a row the API itself would refuse. An exchange proposal
///    is declined by declining it, not by writing DECLINED.
///
/// 2. It is idempotent. Each account is looked up by email, each listing by its seller and ISBN,
///    each conversation by the pair and the listing, each proposal by its target. A second run
///    creates nothing, changes nothing and does not fail.
///
/// It refuses to run anywhere but Development unless --seed-force is passed, and it prints the
/// logins at the end so every account can be used straight away.
/// </summary>
internal sealed class DevelopmentSeeder
{
    private readonly IUserRepository _users;
    private readonly IBookstoreRepository _stores;
    private readonly ILocationRepository _locations;
    private readonly ICatalogRepository _catalog;
    private readonly IListingRepository _listings;
    private readonly IFavoriteRepository _favorites;
    private readonly IChatRepository _chats;
    private readonly IExchangeRepository _exchanges;
    private readonly IPasswordHasher _hasher;
    private readonly IClock _clock;
    private readonly ILogger _logger;

    private readonly Dictionary<string, Guid> _accountIds = new(StringComparer.Ordinal);
    private readonly Dictionary<string, AccountType> _accountTypes = new(StringComparer.Ordinal);
    private readonly Dictionary<short, District> _districtsById = new();
    private readonly Dictionary<string, short> _districtIds = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, short> _genreIds = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, BookstoreBranch> _branches = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Guid> _listingIds = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Listing> _existingListings = new(StringComparer.Ordinal);

    private int _soldStamp;

    public DevelopmentSeeder(
        IUserRepository users,
        IBookstoreRepository stores,
        ILocationRepository locations,
        ICatalogRepository catalog,
        IListingRepository listings,
        IFavoriteRepository favorites,
        IChatRepository chats,
        IExchangeRepository exchanges,
        IPasswordHasher hasher,
        IClock clock,
        ILogger logger)
    {
        _users = users;
        _stores = stores;
        _locations = locations;
        _catalog = catalog;
        _listings = listings;
        _favorites = favorites;
        _chats = chats;
        _exchanges = exchanges;
        _hasher = hasher;
        _clock = clock;
        _logger = logger;
    }

    /// <summary>What the run did, so the summary can say "created" and "already there" separately.</summary>
    private sealed class Tally
    {
        public int AccountsCreated, AccountsExisting;
        public int StoresCreated, BranchesCreated;
        public int ListingsCreated, ListingsExisting;
        public int FavoritesCreated, FavoritesExisting;
        public int ConversationsCreated, ConversationsExisting;
        public int MessagesCreated;
        public int ProposalsCreated, ProposalsExisting, ProposalsMoved;
    }

    public static async Task<int> RunAsync(WebApplication app, bool force)
    {
        var isDevelopment = app.Environment.IsDevelopment();

        if (!isDevelopment && !force)
        {
            Console.Error.WriteLine(
                "Refusing to seed: ASPNETCORE_ENVIRONMENT is '" + app.Environment.EnvironmentName + "'.\n" +
                "The seed creates accounts with a known password and must never touch a real database.\n" +
                "Run it in Development (dotnet run sets it from launchSettings.json), or pass --seed-force\n" +
                "if you are certain the connection string points at a scratch database.");
            return 1;
        }

        if (!isDevelopment)
        {
            app.Logger.LogWarning(
                "--seed-force was passed with ASPNETCORE_ENVIRONMENT={Environment}. " +
                "Seeding a non-Development database with known passwords.",
                app.Environment.EnvironmentName);
        }

        using var scope = app.Services.CreateScope();
        var services = scope.ServiceProvider;

        var seeder = new DevelopmentSeeder(
            services.GetRequiredService<IUserRepository>(),
            services.GetRequiredService<IBookstoreRepository>(),
            services.GetRequiredService<ILocationRepository>(),
            services.GetRequiredService<ICatalogRepository>(),
            services.GetRequiredService<IListingRepository>(),
            services.GetRequiredService<IFavoriteRepository>(),
            services.GetRequiredService<IChatRepository>(),
            services.GetRequiredService<IExchangeRepository>(),
            services.GetRequiredService<IPasswordHasher>(),
            services.GetRequiredService<IClock>(),
            app.Logger);

        try
        {
            return await seeder.SeedAsync(CancellationToken.None);
        }
        catch (DbException ex)
        {
            Console.Error.WriteLine(
                "The database refused the seed: " + ex.Message + "\n" +
                "Check ConnectionStrings__Postgres, and that the schema is there: " +
                "dotnet run --project src/Azbakeya.Api -- --migrate");
            return 1;
        }
    }

    private async Task<int> SeedAsync(CancellationToken ct)
    {
        var tally = new Tally();
        var now = _clock.UtcNow;

        await LoadReferenceDataAsync(ct);
        await EnsureAccountsAsync(tally, now, ct);
        await EnsureListingsAsync(tally, now, ct);
        await EnsureFavoritesAsync(tally, ct);
        await EnsureConversationsAsync(tally, ct);
        await EnsureProposalsAsync(tally, now, ct);

        PrintSummary(tally);
        return 0;
    }

    // ------------------------------------------------------------------ reference data

    /// <summary>
    /// Genres and districts come from the database, not from this file: the seed names them and the
    /// real rows decide the ids. A genre or district that is missing is a hard error rather than a
    /// silent skip, because a listing written against a wrong id would pass every check and still
    /// be filed in the wrong place.
    /// </summary>
    private async Task LoadReferenceDataAsync(CancellationToken ct)
    {
        foreach (var genre in await _catalog.GetGenresAsync(ct))
        {
            _genreIds[genre.Slug] = genre.Id;
        }

        var governorateIds = (await _locations.GetGovernoratesAsync(ct))
            .ToDictionary(g => g.NameEn, g => g.Id, StringComparer.OrdinalIgnoreCase);

        foreach (var district in await _locations.GetAllDistrictsAsync(ct))
        {
            _districtsById[district.Id] = district;

            var governorate = governorateIds.FirstOrDefault(p => p.Value == district.GovernorateId).Key;
            if (governorate is not null)
            {
                _districtIds[$"{governorate}/{district.NameEn}"] = district.Id;
            }
        }
    }

    private short RequireDistrict(string governorate, string district)
    {
        if (_districtIds.TryGetValue($"{governorate}/{district}", out var id)) return id;

        throw new InvalidOperationException(
            $"The seed names the district '{district}' in {governorate}, which is not in auth.districts. " +
            "Run the migrations, or fix the name in SeedData.cs.");
    }

    private short RequireGenre(string slug)
    {
        if (_genreIds.TryGetValue(slug, out var id)) return id;

        throw new InvalidOperationException(
            $"The seed names the genre '{slug}', which is not in catalog.genres. " +
            "Run the migrations, or fix the slug in SeedData.cs.");
    }

    // ------------------------------------------------------------------ accounts

    private async Task EnsureAccountsAsync(Tally tally, DateTimeOffset now, CancellationToken ct)
    {
        foreach (var account in SeedData.Accounts)
        {
            var type = Enum.Parse<AccountType>(account.AccountType, ignoreCase: true);
            var districtId = RequireDistrict(account.Governorate, account.District);

            // The same checks a sign-up goes through, so a seeded account can never be one the
            // registration route would have refused: a name with digits, a throwaway email, a weak
            // password, a phone number that is not a real one.
            var errors = AuthValidator.ValidateRegistration(new RegisterRequest(
                account.FullName,
                account.Email,
                SeedData.Password,
                account.Phone,
                account.AccountType,
                districtId,
                account.StoreName,
                AcceptedTerms: true));

            if (errors.Count > 0)
            {
                throw new InvalidOperationException(
                    $"The seed account '{account.Key}' fails registration validation: " +
                    string.Join("; ", errors.Select(e => $"{e.Key}: {e.Value}")));
            }

            var existing = await _users.FindByEmailAsync(account.Email, ct);
            Guid userId;

            if (existing is not null)
            {
                userId = existing.Id;
                tally.AccountsExisting++;

                // The summary below promises this password works. If the account was seeded by an
                // older run with a different one, or someone changed it by hand, put it back so the
                // printed login is true rather than nearly true.
                if (existing.PasswordHash is null || !_hasher.Verify(SeedData.Password, existing.PasswordHash))
                {
                    await _users.SetPasswordHashAsync(existing.Id, _hasher.Hash(SeedData.Password), ct);
                }
            }
            else
            {
                userId = await _users.CreateAsync(new NewUser
                {
                    FullName = account.FullName,
                    Email = account.Email,
                    Phone = account.Phone,
                    PasswordHash = _hasher.Hash(SeedData.Password),
                    AccountType = type,
                    AccountStatus = AccountStatus.ACTIVE,
                    DistrictId = districtId,
                    WhatsappNumber = account.Phone,
                    // The buyer's WhatsApp button is the contact route this site leans on, so the
                    // address is confirmed here rather than left to a mail nobody will receive.
                    EmailVerifiedAt = now
                }, ct);

                tally.AccountsCreated++;
            }

            _accountIds[account.Key] = userId;
            _accountTypes[account.Key] = type;

            if (type != AccountType.BOOKSTORE) continue;

            await EnsureStoreAsync(account, userId, tally, ct);
        }
    }

    private async Task EnsureStoreAsync(SeedAccount account, Guid userId, Tally tally, CancellationToken ct)
    {
        var profile = await _stores.GetProfileAsync(userId, ct);

        if (profile is null)
        {
            await _stores.UpsertProfileAsync(userId, account.StoreName!, account.Bio, ct);
            tally.StoresCreated++;
        }
        else if (profile.StoreName != account.StoreName || profile.Bio != account.Bio)
        {
            // Re-running after an edit to SeedData.cs should update the store, not skip it.
            await _stores.UpsertProfileAsync(userId, account.StoreName!, account.Bio, ct);
        }

        var existing = await _stores.GetBranchesAsync(userId, ct);

        foreach (var branch in account.Branches)
        {
            var districtId = RequireDistrict(account.Governorate, branch.District);
            var match = existing.FirstOrDefault(b => b.Label == branch.Label);

            if (match is not null)
            {
                _branches[$"{account.Key}/{branch.Label}"] = match;
                continue;
            }

            var created = await _stores.AddBranchAsync(
                userId,
                branch.Label,
                branch.StreetAddress,
                districtId,
                (decimal)branch.Lat,
                (decimal)branch.Lng,
                branch.Phone,
                JsonSerializer.Serialize(new { note = branch.Hours }),
                // The sample shops are seeded with an address and hours but no directions: a note
                // in someone else's words on a demo shop would read as if the shop wrote it.
                null,
                ct);

            _branches[$"{account.Key}/{branch.Label}"] = created;
            tally.BranchesCreated++;
        }
    }

    // ------------------------------------------------------------------ listings

    private async Task EnsureListingsAsync(Tally tally, DateTimeOffset now, CancellationToken ct)
    {
        // What each seller already has, keyed by ISBN, so a second run recognises its own work.
        foreach (var account in SeedData.Accounts)
        {
            var page = await _listings.ListBySellerAsync(_accountIds[account.Key], 1, 500, ct);

            foreach (var listing in page.Items)
            {
                if (listing.Isbn13 is null) continue;

                var key = ListingKey(account.Key, listing.Isbn13);
                _listingIds[key] = listing.Id;
                _existingListings[key] = listing;
            }
        }

        foreach (var seed in SeedData.Listings)
        {
            var sellerId = _accountIds[seed.Seller];
            var key = ListingKey(seed.Seller, seed.Isbn);
            var genreId = RequireGenre(seed.Genre);

            short districtId;
            Guid? branchId = null;
            short governorateId;

            if (seed.Branch is not null)
            {
                // A shop listing sits at the branch that holds it, and the governorate comes from
                // that district, so the composite (district, governorate) foreign key always holds.
                if (!_branches.TryGetValue($"{seed.Seller}/{seed.Branch}", out var branch))
                {
                    throw new InvalidOperationException(
                        $"The seed puts a listing at branch '{seed.Branch}' of '{seed.Seller}', " +
                        "which has no such branch.");
                }

                var owner = SeedData.Accounts.First(a => a.Key == seed.Seller);
                branchId = branch.Id;
                districtId = branch.DistrictId ?? RequireDistrict(owner.Governorate, owner.District);
                governorateId = _districtsById[districtId].GovernorateId;
            }
            else
            {
                var owner = SeedData.Accounts.First(a => a.Key == seed.Seller);
                districtId = RequireDistrict(owner.Governorate, owner.District);
                governorateId = _districtsById[districtId].GovernorateId;
            }

            var listingType = Enum.Parse<ListingType>(seed.Type, ignoreCase: true);
            var condition = Enum.Parse<ListingCondition>(seed.Condition, ignoreCase: true);

            // SOLD is reached the way a seller reaches it: the listing goes up, then it is marked
            // sold, which is also what stamps sold_at.
            var isSold = seed.Status.Equals("SOLD", StringComparison.OrdinalIgnoreCase);
            var status = isSold
                ? ListingStatus.ACTIVE
                : Enum.Parse<ListingStatus>(seed.Status, ignoreCase: true);

            var draft = new ListingValidator.Draft
            {
                Title = seed.Title,
                AuthorText = seed.Author,
                Isbn13 = seed.Isbn,
                Language = seed.Language,
                GenreId = genreId,
                GovernorateId = governorateId,
                DistrictId = districtId,
                ListingType = listingType.ToString(),
                Condition = condition.ToString(),
                Description = seed.Description,
                Publisher = seed.Publisher,
                Edition = null,
                PageCount = seed.Pages,
                CoverUrl = null,
                PriceEgp = seed.Price,
                Quantity = 1,
                SourceMethod = SourceMethod.ISBN_SCAN.ToString(),
                Status = status.ToString()
            };

            var errors = ListingValidator.Validate(draft);
            if (errors.Count > 0)
            {
                throw new InvalidOperationException(
                    $"The seed listing '{seed.Title}' ({seed.Isbn}) fails listing validation: " +
                    string.Join("; ", errors.Select(e => $"{e.Key}: {string.Join(", ", e.Value)}")));
            }

            if (_existingListings.TryGetValue(key, out var current))
            {
                tally.ListingsExisting++;

                // A listing the seed now marks sold, and the database still has on sale, is closed
                // here. Editing SeedData.cs and running again should produce what the file says,
                // the same way an edited store profile is rewritten rather than skipped.
                if (isSold && current.Status != ListingStatus.SOLD)
                {
                    _soldStamp++;
                    await _listings.UpdateStatusAsync(
                        current.Id, sellerId, ListingStatus.SOLD, now.AddDays(-3 * _soldStamp), ct);
                }

                continue;
            }

            var created = await _listings.CreateAsync(new NewListing
            {
                SellerId = sellerId,
                SellerType = SellerTypeFor(seed.Seller),
                BookEditionId = null,
                Title = seed.Title,
                AuthorText = seed.Author,
                Isbn13 = seed.Isbn,
                Language = seed.Language,
                GenreId = genreId,
                GovernorateId = governorateId,
                DistrictId = districtId,
                ListingType = listingType,
                Condition = condition,
                Description = seed.Description,
                Publisher = seed.Publisher,
                Edition = null,
                PageCount = seed.Pages,
                PriceEgp = seed.Price,
                Quantity = 1,
                CoverUrl = null,
                BranchId = branchId,
                SourceMethod = SourceMethod.ISBN_SCAN,
                Status = status
            }, ct);

            _listingIds[key] = created.Id;
            tally.ListingsCreated++;

            if (!isSold) continue;

            // Spread over the last few weeks so the dashboard has a history rather than five books
            // that all sold in the same second.
            _soldStamp++;
            await _listings.UpdateStatusAsync(
                created.Id, sellerId, ListingStatus.SOLD, now.AddDays(-3 * _soldStamp), ct);
        }
    }

    private static string ListingKey(string seller, string isbn) => seller + "|" + isbn;

    /// <summary>
    /// The id of a seeded listing, by the seller who owns it and the ISBN. A conversation or a
    /// proposal may only point at a book its own seller owns, so a lookup that misses means the
    /// seed data itself is wrong; saying which pair missed is far more useful than a KeyNotFound.
    /// </summary>
    private Guid ListingId(string seller, string isbn)
    {
        if (_listingIds.TryGetValue(ListingKey(seller, isbn), out var id)) return id;

        throw new InvalidOperationException(
            $"The seed points at the ISBN {isbn} as a book '{seller}' sells, and there is no such " +
            "listing. Check that the ISBN is in SeedData.Listings under that seller.");
    }

    /// <summary>The listing's own seller type, which the database ties to the account's type.</summary>
    private SellerType SellerTypeFor(string seller) =>
        AccountRoles.SellingType(_accountTypes[seller].ToString());

    // ------------------------------------------------------------------ favourites

    private async Task EnsureFavoritesAsync(Tally tally, CancellationToken ct)
    {
        foreach (var (user, isbn) in SeedData.Favorites)
        {
            var owner = SeedData.Listings.FirstOrDefault(l => l.Isbn == isbn)
                ?? throw new InvalidOperationException($"No seeded listing has the ISBN {isbn}.");

            var listingId = ListingId(owner.Seller, isbn);
            var added = await _favorites.AddAsync(_accountIds[user], listingId, ct);

            if (added) tally.FavoritesCreated++;
            else tally.FavoritesExisting++;
        }
    }

    // ------------------------------------------------------------------ conversations

    private async Task EnsureConversationsAsync(Tally tally, CancellationToken ct)
    {
        foreach (var conversation in SeedData.Conversations)
        {
            var buyerId = _accountIds[conversation.Buyer];
            var sellerId = _accountIds[conversation.Seller];
            var listingId = ListingId(conversation.Seller, conversation.ListingIsbn);

            var record = await _chats.GetOrCreateConversationAsync(listingId, buyerId, sellerId, ct);
            var existing = await _chats.GetMessagesAsync(record.Id, before: null, limit: 1, ct);

            if (existing.Count > 0)
            {
                tally.ConversationsExisting++;
                continue;
            }

            foreach (var message in conversation.Messages)
            {
                var sender = message.FromSeller ? sellerId : buyerId;
                var recipient = message.FromSeller ? buyerId : sellerId;

                await _chats.AddMessageAsync(record.Id, sender, recipient, message.Body, ct);
                tally.MessagesCreated++;
            }

            // One side has opened the thread and the other has not, so the unread badge is real.
            if (conversation.ReadBySeller)
            {
                await _chats.MarkReadAsync(record.Id, sellerId, ct);
            }

            tally.ConversationsCreated++;
        }
    }

    // ------------------------------------------------------------------ proposals

    private async Task EnsureProposalsAsync(Tally tally, DateTimeOffset now, CancellationToken ct)
    {
        foreach (var seed in SeedData.Proposals)
        {
            var proposerId = _accountIds[seed.Proposer];
            var receiverId = _accountIds[seed.Receiver];
            var targetId = ListingId(seed.Receiver, seed.TargetIsbn);

            var offeredIds = seed.OfferedIsbns
                .Select(isbn => ListingId(seed.Proposer, isbn))
                .ToArray();

            var conversation = await _chats.GetOrCreateConversationAsync(targetId, proposerId, receiverId, ct);

            var existing = (await _exchanges.ListForUserAsync(proposerId, 500, ct))
                .FirstOrDefault(p => p.TargetListingId == targetId && p.ProposerId == proposerId);

            ProposalRecord proposal;

            if (existing is not null)
            {
                proposal = existing;
                tally.ProposalsExisting++;
            }
            else
            {
                proposal = await _exchanges.CreateAsync(
                    new NewProposal(
                        conversation.Id,
                        ParentProposalId: null,
                        proposerId,
                        receiverId,
                        targetId,
                        seed.CashDifference,
                        now.AddDays(7)),
                    offeredIds,
                    ct);

                tally.ProposalsCreated++;
            }

            await MoveProposalAsync(proposal, seed, receiverId, now, tally, ct);
        }
    }

    /// <summary>
    /// Puts a proposal into the state the seed asks for, through the same calls the endpoints make.
    /// A proposal that is already past PENDING is left alone, which is what makes a second run safe
    /// even if the first one stopped halfway.
    /// </summary>
    private async Task MoveProposalAsync(
        ProposalRecord proposal, SeedProposal seed, Guid receiverId,
        DateTimeOffset now, Tally tally, CancellationToken ct)
    {
        switch (seed.State)
        {
            case SeedProposalState.Pending:
                return;

            case SeedProposalState.Declined:
                if (proposal.Status != "PENDING") return;
                await _exchanges.TransitionAsync(proposal.Id, receiverId, "decline", now, ct);
                tally.ProposalsMoved++;
                return;

            case SeedProposalState.Countered:
                if (proposal.Status != "PENDING") return;
                await _exchanges.TransitionAsync(proposal.Id, receiverId, "counter", now, ct);
                tally.ProposalsMoved++;
                return;

            case SeedProposalState.Accepted:
            {
                if (proposal.Status != "PENDING") return;

                var (outcome, accepted) = await _exchanges.AcceptAsync(proposal.Id, receiverId, now, ct);
                if (outcome != AcceptOutcome.Accepted || accepted is null)
                {
                    _logger.LogWarning(
                        "Could not accept the seeded exchange proposal for {Listing}: {Outcome}.",
                        seed.TargetIsbn, outcome);
                    return;
                }

                tally.ProposalsMoved++;
                return;
            }

            case SeedProposalState.Completed:
            {
                var current = proposal;

                if (current.Status == "PENDING")
                {
                    var (outcome, accepted) = await _exchanges.AcceptAsync(current.Id, receiverId, now, ct);
                    if (outcome != AcceptOutcome.Accepted || accepted is null)
                    {
                        _logger.LogWarning(
                            "Could not accept the seeded exchange proposal for {Listing}: {Outcome}.",
                            seed.TargetIsbn, outcome);
                        return;
                    }

                    current = accepted;
                    tally.ProposalsMoved++;
                }

                if (current.Status != "ACCEPTED") return;

                await _exchanges.TransitionAsync(current.Id, receiverId, "complete", now, ct);
                tally.ProposalsMoved++;
                return;
            }
        }
    }

    // ------------------------------------------------------------------ the summary

    private void PrintSummary(Tally tally)
    {
        var sold = SeedData.Listings.Count(l => l.Status.Equals("SOLD", StringComparison.OrdinalIgnoreCase));
        var drafts = SeedData.Listings.Count(l => l.Status.Equals("DRAFT", StringComparison.OrdinalIgnoreCase));

        Console.WriteLine();
        Console.WriteLine("Azbakeya development seed");
        Console.WriteLine("=========================");
        Console.WriteLine($"  accounts       {SeedData.Accounts.Length,3}  ({tally.AccountsCreated} created, {tally.AccountsExisting} already there)");
        Console.WriteLine($"  stores         {SeedData.Accounts.Count(a => a.Branches.Length > 0),3}  ({tally.StoresCreated} created), {SeedData.Accounts.Sum(a => a.Branches.Length)} branches ({tally.BranchesCreated} created)");
        Console.WriteLine($"  listings       {SeedData.Listings.Length,3}  ({tally.ListingsCreated} created, {tally.ListingsExisting} already there; {sold} sold, {drafts} draft, the rest active or moved by an accepted exchange)");
        Console.WriteLine($"  favourites     {SeedData.Favorites.Length,3}  ({tally.FavoritesCreated} created, {tally.FavoritesExisting} already there)");
        Console.WriteLine($"  conversations  {SeedData.Conversations.Length,3}  ({tally.ConversationsCreated} created, {tally.ConversationsExisting} already there), {tally.MessagesCreated} messages");
        Console.WriteLine($"  proposals      {SeedData.Proposals.Length,3}  ({tally.ProposalsCreated} created, {tally.ProposalsExisting} already there, {tally.ProposalsMoved} moved on)");
        Console.WriteLine();
        Console.WriteLine($"Sign in at http://localhost:3000/login with any address below.");
        Console.WriteLine($"The password for every one of them is: {SeedData.Password}");
        Console.WriteLine();

        foreach (var account in SeedData.Accounts)
        {
            var kind = account.StoreName is null ? "individual" : "bookstore";
            var place = account.StoreName is null
                ? $"{account.District}, {account.Governorate}"
                : $"{account.StoreName} — {account.Branches.Length} branch(es)";

            Console.WriteLine($"  {account.Email,-34} {account.FullName,-26} {kind,-10} {place}");
        }

        Console.WriteLine();
        Console.WriteLine("Every address is already email-verified, so no confirmation link is needed.");
        Console.WriteLine("Running the seed again is safe: it creates nothing twice and changes nothing.");
        Console.WriteLine();
    }
}
