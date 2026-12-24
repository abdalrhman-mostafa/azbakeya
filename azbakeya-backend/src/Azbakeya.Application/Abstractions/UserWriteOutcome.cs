namespace Azbakeya.Application.Abstractions;

/// <summary>
/// What happened when an administrator acted on another account. The refusals are values rather
/// than exceptions because each one is a sentence the console shows, and each one exists to stop a
/// specific mistake: locking the site out of moderation, or changing a role that is not there to
/// change.
/// </summary>
public enum UserWriteOutcome
{
    /// <summary>The change was made and recorded.</summary>
    Done,

    /// <summary>No such account, or it has already been deleted.</summary>
    NotFound,

    /// <summary>The account is deleted or banned, so its role is not a thing to change.</summary>
    NotActive,

    /// <summary>This is the last active administrator. Removing them closes the console for good.</summary>
    LastAdmin,

    /// <summary>An administrator cannot do this to their own account.</summary>
    Self,

    /// <summary>
    /// Another console action crossed this one and the database refused to pick a winner. Nothing
    /// was written; the administrator tries again.
    /// </summary>
    Busy,
}
