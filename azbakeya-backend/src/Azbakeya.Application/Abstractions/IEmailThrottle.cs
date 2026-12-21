namespace Azbakeya.Application.Abstractions;

/// <summary>
/// A ceiling on how much mail the site will send, so the signup and reset forms cannot be used to
/// bomb an inbox or burn the mail provider's quota under the site's own name.
///
/// Two budgets, because they stop two different things:
///
///   * per address, a handful an hour. One person who mistypes their address and asks twice more is
///     fine; a script pointed at somebody's inbox is not.
///   * in total, a much larger number an hour. That is the one that protects the provider's sending
///     quota and the domain's reputation when a thousand addresses are hit at once.
///
/// A refusal is silent to the caller: the endpoints that use this answer the same way whether mail
/// went out or not, so nothing here can be used to find out who is registered.
/// </summary>
public interface IEmailThrottle
{
    /// <summary>
    /// True when one more message to this address is allowed right now. A false answer must not
    /// change the response the caller sends back.
    /// </summary>
    bool TryAcquire(string? address, DateTimeOffset now);
}
