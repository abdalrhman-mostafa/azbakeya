using System.Diagnostics.CodeAnalysis;

namespace Azbakeya.Domain.Users;

/// <summary>
/// What an account may do, in one place.
///
/// An administrator is a superset of a normal account, not a third kind of person: an administrator
/// can publish a listing, message a seller, favourite a book and report a listing exactly as anyone
/// else can, and the moderation endpoints are the one thing that is theirs alone (they are held by
/// the Admin authorization policy, which reads the same claim).
///
/// This type exists because the same question - "may this account sell?" - used to be answered by
/// writing the two allowed types out at each call site, and every one of those lists quietly made an
/// administrator unable to do the thing: the account was promoted and lost the ability to publish.
/// A new account type, or a new role, is now one edit here rather than a search for every list.
/// </summary>
public static class AccountRoles
{
    /// <summary>
    /// Whether the account may put something into the marketplace: publish a listing, import a
    /// sheet, read a shelf from a photo. Everyone but a value the database does not allow.
    /// </summary>
    public static bool CanSell([NotNullWhen(true)] string? accountType) =>
        accountType is "INDIVIDUAL" or "BOOKSTORE" or "ADMIN";

    /// <summary>
    /// How the account sells, as the listing row records it. The storefront knows two sellers - a
    /// person and a shop - and an administrator selling a book is a person selling a book: their
    /// listing is an ordinary individual listing, and nothing public says otherwise.
    /// </summary>
    public static Catalog.SellerType SellingType(string? accountType) =>
        accountType == "BOOKSTORE" ? Catalog.SellerType.BOOKSTORE : Catalog.SellerType.INDIVIDUAL;
}
