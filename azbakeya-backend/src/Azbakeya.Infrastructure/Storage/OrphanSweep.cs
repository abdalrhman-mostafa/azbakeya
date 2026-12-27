namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// What the nightly photo cleanup is allowed to delete.
///
/// A photo in the bucket is two objects under one stem: the file the seller uploaded
/// (<c>listings/{id}/{guid}.jpg</c>) and the WebP copy the site serves beside it
/// (<c>listings/{id}/{guid}.webp</c>). A row names the copy. Deleting the original, which no row
/// names, is deleting by stem - and <c>IObjectStorage.DeleteAsync</c> removes a stem and everything
/// under it, so the copy the row still points at went with it. Every cover older than a day was
/// destroyed that way on 2026-12-27, one worker run at a time.
///
/// So a row protects a stem, not only the exact key it names: an object is deletable only when
/// neither it nor its sibling appears in any row the site draws from.
/// </summary>
public static class OrphanSweep
{
    /// <summary>An object's key without its extension: the name both halves of a photo share.</summary>
    public static string StemOf(string objectKey) => Path.ChangeExtension(objectKey, null) ?? objectKey;

    /// <summary>The stems a set of referenced keys protects.</summary>
    public static HashSet<string> StemsOf(IEnumerable<string> keys) =>
        keys.Where(key => !string.IsNullOrEmpty(key))
            .Select(StemOf)
            .ToHashSet(StringComparer.Ordinal);

    /// <summary>
    /// True when this object may be deleted: nothing the site draws from names it, and nothing names
    /// the other half of the photo it belongs to.
    /// </summary>
    public static bool MayDelete(string objectKey, HashSet<string> referenced, HashSet<string> referencedStems) =>
        !referenced.Contains(objectKey) && !referencedStems.Contains(StemOf(objectKey));
}
