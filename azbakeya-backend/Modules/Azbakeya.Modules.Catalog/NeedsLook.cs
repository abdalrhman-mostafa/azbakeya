using Azbakeya.Domain.Catalog;

namespace Azbakeya.Modules.Catalog;

/// <summary>
/// What makes a listing that just went live worth a moderator's eye. The list is short on purpose:
/// each reason is a hole a buyer sees, and something the console can put right - the title is
/// missing, or there is no picture at all. A listing that has both is not reported, however thin
/// its description is, because that is a judgement call and not a fault.
/// </summary>
public static class NeedsLook
{
    public const string NoTitle = "no title";
    public const string NoPhoto = "no photo";

    public static IReadOnlyList<string> Reasons(Listing listing, int photoCount)
    {
        var reasons = new List<string>();

        if (string.IsNullOrWhiteSpace(listing.Title)) reasons.Add(NoTitle);

        // A cover is the picture the cards show; a listing with photos but no cover still shows one
        // of them, so only a listing with no picture anywhere is reported.
        if (string.IsNullOrWhiteSpace(listing.CoverUrl) && photoCount == 0) reasons.Add(NoPhoto);

        return reasons;
    }
}
