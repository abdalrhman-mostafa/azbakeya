using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Azbakeya.Modules.Auth.Contracts;

namespace Azbakeya.Modules.Auth;

public sealed class AuthService
{
    public static readonly TimeSpan SessionLifetime = TimeSpan.FromDays(30);

    private const string DummyHash =
        "$argon2id$v=19$m=19456,t=2,p=1$YWJjZGVmZ2hpamtsbW5vcA==$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXphYmNkZWY=";

    private readonly IUserRepository _users;
    private readonly ISessionRepository _sessions;
    private readonly IPasswordHasher _hasher;
    private readonly ISessionTokenService _tokens;
    private readonly IClock _clock;

    public AuthService(IUserRepository users, ISessionRepository sessions, IPasswordHasher hasher, ISessionTokenService tokens, IClock clock)
    {
        _users = users;
        _sessions = sessions;
        _hasher = hasher;
        _tokens = tokens;
        _clock = clock;
    }

    private const string RegistrationConflictMessage =
        "Unable to create an account with these details. If you already have an account, try signing in or resetting your password.";

    public async Task<(AuthOutcome Outcome, IReadOnlyDictionary<string, string>? Errors)> RegisterAsync(
        RegisterRequest request, string? userAgent, string? ip, CancellationToken ct)
    {
        var errors = AuthValidator.ValidateRegistration(request);
        if (errors.Count > 0) return (AuthOutcome.Fail(400, "Validation failed."), errors);

        var email = request.Email!.Trim();
        if (await _users.EmailExistsAsync(email, ct))
        {
            return (AuthOutcome.Fail(409, RegistrationConflictMessage),
                new Dictionary<string, string> { ["account"] = RegistrationConflictMessage });
        }

        // The number is stored, checked for duplicates and turned into a WhatsApp link in one shape:
        // E.164. The validator has already refused anything that cannot exist in its own country, so
        // a number that reaches here normalises; the check is repeated rather than assumed.
        string? phone = null;
        if (!string.IsNullOrWhiteSpace(request.Phone))
        {
            PhoneNumbers.TryNormalize(request.Phone, out phone, out var phoneProblem);
            if (phone is null)
            {
                return (AuthOutcome.Fail(400, "Validation failed."),
                    new Dictionary<string, string> { ["phone"] = phoneProblem ?? "Enter a valid phone number." });
            }

            if (await _users.PhoneExistsAsync(phone, ct))
            {
                return (AuthOutcome.Fail(409, RegistrationConflictMessage),
                    new Dictionary<string, string> { ["account"] = RegistrationConflictMessage });
            }
        }

        var accountType = Enum.Parse<AccountType>(request.AccountType!.Trim().ToUpperInvariant());
        var userId = await _users.CreateAsync(new NewUser
        {
            FullName = request.FullName!.Trim(),
            Email = email,
            Phone = phone,
            PasswordHash = _hasher.Hash(request.Password!),
            AccountType = accountType,
            AccountStatus = AccountStatus.ACTIVE,
            DistrictId = request.DistrictId,
            // The number a buyer's WhatsApp button will open, in the one shape the link builder
            // and the database both accept: the same E.164 value, not a second guess at it.
            WhatsappNumber = phone,
            PreferredLanguage = NormaliseLanguage(request.Language)
        }, ct);

        if (accountType == AccountType.BOOKSTORE && !string.IsNullOrWhiteSpace(request.StoreName))
        {
            await _users.CreateBookstoreProfileAsync(userId, request.StoreName.Trim(), ct);
        }

        var user = await _users.FindByIdAsync(userId, ct)
                   ?? throw new InvalidOperationException("Created user could not be read back.");

        var token = await IssueSessionAsync(user.Id, userAgent, ip, ct);
        return (AuthOutcome.Success(user, token), null);
    }

    public async Task<AuthOutcome> LoginAsync(LoginRequest request, string? userAgent, string? ip, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password))
            return AuthOutcome.Fail(400, "Enter your email and password.");

        var user = await _users.FindByEmailAsync(request.Email.Trim(), ct);

        // Always run a verification so a missing account and a wrong password cost the same time.
        var passwordMatches = _hasher.Verify(request.Password, user?.PasswordHash ?? DummyHash);

        if (user is null || user.PasswordHash is null || !passwordMatches)
            return AuthOutcome.Fail(401, "Email or password is incorrect.");

        if (user.AccountStatus is AccountStatus.SUSPENDED or AccountStatus.BANNED)
            return AuthOutcome.Fail(403, "This account cannot sign in. Contact support.");

        var token = await IssueSessionAsync(user.Id, userAgent, ip, ct);
        return AuthOutcome.Success(user, token);
    }

    public async Task LogoutAsync(string? sessionToken, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(sessionToken)) return;
        await _sessions.RevokeAsync(_tokens.Hash(sessionToken), _clock.UtcNow, ct);
    }

    public async Task<AuthOutcome> SignInByUserIdAsync(Guid userId, string? userAgent, string? ip, CancellationToken ct)
    {
        var user = await _users.FindByIdAsync(userId, ct);
        if (user is null) return AuthOutcome.Fail(404, "Account not found.");
        if (user.AccountStatus is AccountStatus.SUSPENDED or AccountStatus.BANNED)
            return AuthOutcome.Fail(403, "This account cannot sign in.");

        var token = await IssueSessionAsync(user.Id, userAgent, ip, ct);
        return AuthOutcome.Success(user, token);
    }

    private async Task<string> IssueSessionAsync(Guid userId, string? userAgent, string? ip, CancellationToken ct)
    {
        var token = _tokens.CreateToken();
        await _sessions.CreateAsync(userId, _tokens.Hash(token), _clock.UtcNow.Add(SessionLifetime), userAgent, ip, ct);
        return token;
    }

    /// <summary>
    /// The only two languages the site speaks. Anything else is the English default rather than an
    /// error: a client that does not know about this field yet must still be able to register.
    /// </summary>
    public static string NormaliseLanguage(string? language) =>
        string.Equals(language?.Trim(), "ar", StringComparison.OrdinalIgnoreCase) ? "ar" : "en";

}
