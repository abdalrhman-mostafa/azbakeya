namespace Azbakeya.Application.Abstractions;

/// <summary>
/// Keeps a lockout on the account being guessed at, not on the address guessing.
///
/// The only limit on login was per address, so ten wrong passwords aimed at one account locked out
/// every other person behind the same address, and an attacker on a thousand addresses was not
/// slowed down at all. This counts failures per account: the account that is being guessed at is
/// the one that waits, and everybody else carries on.
/// </summary>
public interface ILoginThrottle
{
    /// <summary>Whether this account has failed enough to be made to wait.</summary>
    bool IsLocked(string? email);

    /// <summary>Records a failed attempt for the account.</summary>
    void RecordFailure(string? email);

    /// <summary>Forgets the failures: the person proved they know the password.</summary>
    void Clear(string? email);
}
