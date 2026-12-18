namespace Azbakeya.Application.Abstractions;

public interface ISessionTokenService
{
    string CreateToken();
    string Hash(string token);
    string CreateCsrfToken();
}
