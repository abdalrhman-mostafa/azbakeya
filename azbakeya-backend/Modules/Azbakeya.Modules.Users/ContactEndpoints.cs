using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Users;

/**
 * Who a signed-in buyer reaches, and how.
 *
 * Contact details are not published anywhere else. The public seller card and the public bookstore
 * profile carry the shop, the place and the stock, and nothing a stranger can use to message the
 * seller: no WhatsApp number, no Facebook handle, no branch phone. This endpoint is the only source
 * of them, it requires a session, and it answers with exactly the channels the pages used to render
 * for everyone.
 *
 * The old rule still holds: an account with nothing on sale is a buyer, and walking every id must
 * not collect the numbers of people who never offered anything.
 */
public static class ContactEndpoints
{
    public static IEndpointRouteBuilder MapContactEndpoints(this IEndpointRouteBuilder app)
    {
        var contact = app.MapGroup("/api/contact").WithTags("Contact");

        // The channels for one listing. A listing may carry its own number, which is the one a buyer
        // of that book should use; when it has none, the seller's account-wide number is the answer.
        contact.MapGet("/listings/{id:guid}", async (Guid id, IUserRepository users, IListingRepository listings,
            CancellationToken ct) =>
        {
            var listing = await listings.GetByIdAsync(id, ct);
            if (listing is null || listing.Status != Azbakeya.Domain.Catalog.ListingStatus.ACTIVE) return Results.NotFound();

            var profile = await users.FindPublicProfileAsync(listing.SellerId, ct);
            if (profile is null) return Results.NotFound();

            return Results.Ok(new
            {
                whatsappNumber = string.IsNullOrWhiteSpace(listing.WhatsappNumber)
                    ? profile.WhatsappNumber
                    : listing.WhatsappNumber,
                facebookUrl = string.IsNullOrWhiteSpace(listing.FacebookUrl)
                    ? profile.FacebookUrl
                    : listing.FacebookUrl,
                // Instagram is the seller's account, never the listing's: a shop that runs one
                // Instagram for all its stock should not have to paste it into every listing.
                instagramHandle = profile.InstagramHandle,
                // The seller's own site and TikTok, on the same rule: they belong to the account.
                websiteUrl = profile.WebsiteUrl,
                tiktokUrl = profile.TikTokUrl
            });
        }).RequireAuthorization(Policies.VerifiedEmail)
          .RequireRateLimiting("seller-contact")
          .WithName("ListingContact");

        contact.MapGet("/sellers/{id:guid}", async (Guid id, IUserRepository users,
            IListingRepository listings, IBookstoreRepository stores, CancellationToken ct) =>
        {
            var profile = await users.FindPublicProfileAsync(id, ct);
            if (profile is null) return Results.NotFound();

            if (!await listings.HasActiveListingAsync(id, ct))
            {
                return Results.Ok(new
                {
                    whatsappNumber = (string?)null,
                    facebookUrl = (string?)null,
                    instagramHandle = (string?)null,
                    websiteUrl = (string?)null,
                    tiktokUrl = (string?)null,
                    branches = Array.Empty<object>()
                });
            }

            var branches = await stores.GetBranchesAsync(id, ct);

            return Results.Ok(new
            {
                whatsappNumber = profile.WhatsappNumber,
                facebookUrl = profile.FacebookUrl,
                instagramHandle = profile.InstagramHandle,
                websiteUrl = profile.WebsiteUrl,
                tiktokUrl = profile.TikTokUrl,
                branches = branches
                    .Where(b => !string.IsNullOrWhiteSpace(b.Phone))
                    .Select(b => new { id = b.Id, phone = b.Phone })
                    .ToList()
            });
        }).RequireAuthorization(Policies.VerifiedEmail)
          .RequireRateLimiting("seller-contact")
          .WithName("SellerContact");

        return app;
    }
}
