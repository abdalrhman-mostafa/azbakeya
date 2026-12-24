using System.Security.Cryptography;
using System.Text;
using Azbakeya.Application.Abstractions;
using Konscious.Security.Cryptography;

namespace Azbakeya.Infrastructure.Security;

/// <summary>Argon2id with the OWASP-recommended parameters (19 MiB, t=2, p=1).</summary>
public sealed class Argon2PasswordHasher : IPasswordHasher
{
    private const int MemoryKb = 19456;
    private const int Iterations = 2;
    private const int Parallelism = 1;
    private const int SaltSize = 16;
    private const int HashSize = 32;
    private const int MaxPasswordLength = 1024;
    private const int MinMemoryKb = 1024;
    private const int MaxMemoryKb = 131072;
    private const int MaxIterations = 16;
    private const int MaxParallelism = 8;
    private const string Prefix = "$argon2id$v=19$";

    public string Hash(string password)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(password);
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var hash = Derive(password, salt, MemoryKb, Iterations, Parallelism, HashSize);
        return string.Concat(
            Prefix,
            "m=", MemoryKb, ",t=", Iterations, ",p=", Parallelism, "$",
            Convert.ToBase64String(salt), "$",
            Convert.ToBase64String(hash));
    }

    public bool Verify(string password, string hash)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length > MaxPasswordLength || string.IsNullOrWhiteSpace(hash))
            return false;
        if (!hash.StartsWith(Prefix, StringComparison.Ordinal)) return false;

        var rest = hash[Prefix.Length..];
        var parts = rest.Split('$');
        if (parts.Length != 3) return false;

        var parameters = parts[0].Split(',');
        if (parameters.Length != 3) return false;

        if (!TryReadParameter(parameters[0], "m=", out var memory) || memory is < MinMemoryKb or > MaxMemoryKb) return false;
        if (!TryReadParameter(parameters[1], "t=", out var iterations) || iterations is < 1 or > MaxIterations) return false;
        if (!TryReadParameter(parameters[2], "p=", out var parallelism) || parallelism is < 1 or > MaxParallelism) return false;

        byte[] salt, expected;
        try
        {
            salt = Convert.FromBase64String(parts[1]);
            expected = Convert.FromBase64String(parts[2]);
        }
        catch (FormatException)
        {
            return false;
        }
        if (salt.Length < 8 || expected.Length is < 16 or > 128) return false;

        var actual = Derive(password, salt, memory, iterations, parallelism, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    private static byte[] Derive(string password, byte[] salt, int memory, int iterations, int parallelism, int size)
    {
        using var argon2 = new Argon2id(Encoding.UTF8.GetBytes(password))
        {
            Salt = salt,
            MemorySize = memory,
            Iterations = iterations,
            DegreeOfParallelism = parallelism
        };
        return argon2.GetBytes(size);
    }

    private static bool TryReadParameter(string value, string prefix, out int result)
    {
        result = 0;
        return value.StartsWith(prefix, StringComparison.Ordinal)
               && int.TryParse(value[prefix.Length..], out result);
    }
}
