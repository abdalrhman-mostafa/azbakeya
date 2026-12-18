using System.Security.Cryptography;
using System.Text;
using Azbakeya.Application.Abstractions;

namespace Azbakeya.Infrastructure.Security;

/// <summary>
/// Session tokens are 256-bit random values. Only their SHA-256 hash is stored,
/// so a database leak cannot be replayed as a live session.
/// </summary>
public sealed class SessionTokenService : ISessionTokenService
{
    public string CreateToken() => Base64Url(RandomNumberGenerator.GetBytes(32));

    public string CreateCsrfToken() => Base64Url(RandomNumberGenerator.GetBytes(32));

    public string Hash(string token)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');
}
