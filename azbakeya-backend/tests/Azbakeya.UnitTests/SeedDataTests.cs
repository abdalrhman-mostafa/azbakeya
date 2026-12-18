using Azbakeya.Api.Development;
using Azbakeya.Domain.Catalog;
using Azbakeya.Domain.Users;
using Azbakeya.Modules.Auth;
using Azbakeya.Modules.Auth.Contracts;
using Azbakeya.Modules.Catalog;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The seed is data, and data rots. These checks are the ones the seeder itself would only discover
/// against a live database, moved to build time: a conversation pointing at a book its seller does
/// not own, an ISBN that would fail the listing validator, a proposal whose offered book belongs to
/// the other side. Every one of them was a real failure while the seed was being written.
/// </summary>
public class SeedDataTests
{
    private static readonly HashSet<string> GenreSlugs = new(StringComparer.OrdinalIgnoreCase)
    {
        "fiction", "non-fiction", "academic", "school", "children", "religion", "self-development",
        "history", "science-tech", "poetry-literature", "comics", "other", "fantasy",
        "science-fiction", "horror", "mystery-thriller", "romance", "biography", "philosophy",
        "business-economics", "art-design", "travel", "cooking", "health-medicine", "law",
        "languages", "sports", "politics", "reference",
    };

    private static Dictionary<string, SeedAccount> AccountsByKey() =>
        SeedData.Accounts.ToDictionary(a => a.Key, StringComparer.Ordinal);

    private static IEnumerable<SeedListing> ListingsOf(string seller) =>
        SeedData.Listings.Where(l => l.Seller == seller);

    [Fact]
    public void Every_Seller_Named_By_A_Listing_Exists()
    {
        var accounts = AccountsByKey();

        foreach (var listing in SeedData.Listings)
        {
            Assert.True(accounts.ContainsKey(listing.Seller),
                $"Listing '{listing.Title}' names the unknown seller '{listing.Seller}'.");
        }
    }

    [Fact]
    public void Every_Account_Passes_Registration_Validation()
    {
        foreach (var account in SeedData.Accounts)
        {
            var errors = AuthValidator.ValidateRegistration(new RegisterRequest(
                account.FullName, account.Email, SeedData.Password, account.Phone,
                account.AccountType, DistrictId: 1, account.StoreName, AcceptedTerms: true));

            Assert.True(errors.Count == 0,
                $"Account '{account.Key}' fails registration validation: " +
                string.Join("; ", errors.Select(e => $"{e.Key}: {e.Value}")));
        }
    }

    [Fact]
    public void Account_Emails_And_Phones_Are_Unique()
    {
        Assert.Equal(SeedData.Accounts.Length, SeedData.Accounts.Select(a => a.Email).Distinct().Count());
        Assert.Equal(SeedData.Accounts.Length, SeedData.Accounts.Select(a => a.Phone).Distinct().Count());
    }

    [Fact]
    public void Bookstores_Have_A_Store_Name_And_Individuals_Do_Not()
    {
        foreach (var account in SeedData.Accounts)
        {
            var isStore = account.AccountType == "BOOKSTORE";

            Assert.Equal(isStore, !string.IsNullOrWhiteSpace(account.StoreName));
            Assert.Equal(isStore, account.Branches.Length > 0);
        }
    }

    [Fact]
    public void Two_Bookstores_Have_More_Than_One_Branch()
    {
        Assert.True(SeedData.Accounts.Count(a => a.Branches.Length >= 2) >= 2);
    }

    [Fact]
    public void Every_Listing_Passes_Listing_Validation()
    {
        foreach (var listing in SeedData.Listings)
        {
            var isSold = listing.Status.Equals("SOLD", StringComparison.OrdinalIgnoreCase);

            var draft = new ListingValidator.Draft
            {
                Title = listing.Title,
                AuthorText = listing.Author,
                Isbn13 = listing.Isbn,
                Language = listing.Language,
                GenreId = 1,
                GovernorateId = 1,
                DistrictId = 1,
                ListingType = listing.Type,
                Condition = listing.Condition,
                Description = listing.Description,
                Publisher = listing.Publisher,
                PageCount = listing.Pages,
                PriceEgp = listing.Price,
                Quantity = 1,
                SourceMethod = SourceMethod.ISBN_SCAN.ToString(),
                // The seeder creates a sold book as active and then marks it sold, so the draft it
                // validates is the active one.
                Status = isSold ? ListingStatus.ACTIVE.ToString() : listing.Status
            };

            var errors = ListingValidator.Validate(draft);
            Assert.True(errors.Count == 0,
                $"Listing '{listing.Title}' ({listing.Isbn}) fails listing validation: " +
                string.Join("; ", errors.Select(e => $"{e.Key}: {string.Join(", ", e.Value)}")));
        }
    }

    [Fact]
    public void Every_Isbn_Has_A_Valid_Check_Digit()
    {
        foreach (var listing in SeedData.Listings)
        {
            Assert.True(ListingValidator.IsValidIsbn13(listing.Isbn),
                $"'{listing.Title}' has the ISBN {listing.Isbn}, which fails the check digit.");
        }
    }

    [Fact]
    public void Every_Genre_Is_One_The_Taxonomy_Has()
    {
        foreach (var listing in SeedData.Listings)
        {
            Assert.True(GenreSlugs.Contains(listing.Genre),
                $"Listing '{listing.Title}' names the unknown genre '{listing.Genre}'.");
        }
    }

    [Fact]
    public void Every_Language_Is_One_The_Column_Accepts()
    {
        foreach (var listing in SeedData.Listings)
        {
            Assert.Contains(listing.Language, ListingValidator.Languages);
        }
    }

    [Fact]
    public void No_Seller_Has_Two_Listings_Of_The_Same_Isbn()
    {
        // The seed recognises its own work by seller and ISBN, so a duplicate pair would mean the
        // second one is silently never created.
        var duplicates = SeedData.Listings
            .GroupBy(l => (l.Seller, l.Isbn))
            .Where(g => g.Count() > 1)
            .Select(g => $"{g.Key.Seller}/{g.Key.Isbn}")
            .ToArray();

        Assert.Empty(duplicates);
    }

    [Fact]
    public void An_Exchange_Has_No_Price_And_A_Sale_Has_One()
    {
        foreach (var listing in SeedData.Listings)
        {
            if (listing.Type.Equals("EXCHANGE", StringComparison.OrdinalIgnoreCase))
            {
                Assert.Null(listing.Price);
            }
            else
            {
                Assert.NotNull(listing.Price);
            }
        }
    }

    [Fact]
    public void A_Branch_Listing_Names_A_Branch_Of_Its_Own_Store()
    {
        var accounts = AccountsByKey();

        foreach (var listing in SeedData.Listings.Where(l => l.Branch is not null))
        {
            var owner = accounts[listing.Seller];

            Assert.True(owner.Branches.Any(b => b.Label == listing.Branch),
                $"Listing '{listing.Title}' sits at '{listing.Branch}', which '{listing.Seller}' does not have.");
        }
    }

    [Fact]
    public void Every_Conversation_Is_About_A_Book_Its_Seller_Owns()
    {
        foreach (var conversation in SeedData.Conversations)
        {
            Assert.NotEqual(conversation.Buyer, conversation.Seller);
            Assert.Contains(ListingsOf(conversation.Seller), l => l.Isbn == conversation.ListingIsbn);
            Assert.NotEmpty(conversation.Messages);
        }
    }

    [Fact]
    public void Every_Proposal_Swaps_Books_The_Two_Sides_Own()
    {
        foreach (var proposal in SeedData.Proposals)
        {
            Assert.NotEqual(proposal.Proposer, proposal.Receiver);

            Assert.True(ListingsOf(proposal.Receiver).Any(l => l.Isbn == proposal.TargetIsbn),
                $"Proposal target {proposal.TargetIsbn} is not a book '{proposal.Receiver}' sells.");

            Assert.NotEmpty(proposal.OfferedIsbns);

            foreach (var offered in proposal.OfferedIsbns)
            {
                Assert.True(ListingsOf(proposal.Proposer).Any(l => l.Isbn == offered),
                    $"Proposal offers {offered}, which '{proposal.Proposer}' does not sell.");
            }
        }
    }

    [Fact]
    public void A_Proposal_Is_About_A_Book_That_Is_Still_On_Sale()
    {
        // Accepting needs an active target, so a proposal whose target the seed has already sold
        // would fail to reach its state and quietly stay pending.
        foreach (var proposal in SeedData.Proposals)
        {
            var target = ListingsOf(proposal.Receiver).First(l => l.Isbn == proposal.TargetIsbn);

            Assert.Equal("ACTIVE", target.Status);
        }
    }

    [Fact]
    public void Every_Proposal_State_Appears_At_Least_Once()
    {
        var states = SeedData.Proposals.Select(p => p.State).Distinct().ToArray();

        Assert.Equal(Enum.GetValues<SeedProposalState>().Length, states.Length);
    }

    [Fact]
    public void Every_Favourite_Is_A_Real_Listing_And_A_Real_User()
    {
        var accounts = AccountsByKey();

        foreach (var (user, isbn) in SeedData.Favorites)
        {
            Assert.True(accounts.ContainsKey(user));
            Assert.Contains(SeedData.Listings, l => l.Isbn == isbn);
        }
    }

    [Fact]
    public void The_Seed_Is_Big_Enough_To_Test_With()
    {
        Assert.InRange(SeedData.Accounts.Length, 8, 8);
        Assert.InRange(SeedData.Listings.Length, 45, 65);
        Assert.True(SeedData.Listings.Count(l => l.Language == "ar") >= 20);
        Assert.True(SeedData.Listings.Count(l => l.Status == "SOLD") >= 2);
        Assert.True(SeedData.Listings.Count(l => l.Status == "DRAFT") >= 1);
        Assert.True(SeedData.Conversations.Length >= 3);
        Assert.True(SeedData.Favorites.Length >= 3);
    }

    [Fact]
    public void The_Shared_Password_Passes_The_Password_Rules()
    {
        Assert.Null(AuthValidator.ValidatePassword(SeedData.Password));
    }
}
