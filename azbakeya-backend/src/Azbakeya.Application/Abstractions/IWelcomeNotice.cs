namespace Azbakeya.Application.Abstractions;

/// <summary>
/// The one notice a new account gets, once: where the guide is.
///
/// It is in-app only on purpose. A brand-new account that has just confirmed its address is the
/// worst moment to also put a push on the phone it registered from: the bell is a place the reader
/// goes, and a push is something that arrives.
///
/// "Once" is the claim, not a flag on the account: the first confirmation owns the row and every
/// later one - a second link requested and spent, a Google sign-in that finds the address already
/// confirmed - gets nothing.
/// </summary>
public interface IWelcomeNotice
{
    Task WelcomeAsync(Guid userId, CancellationToken ct);
}
