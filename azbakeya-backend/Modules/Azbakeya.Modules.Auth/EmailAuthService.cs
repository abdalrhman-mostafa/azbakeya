using Azbakeya.Application.Abstractions;
using Azbakeya.Domain.Users;
using Azbakeya.Infrastructure.Email;
using Microsoft.Extensions.Options;

namespace Azbakeya.Modules.Auth;

public enum PasswordResetStatus
{
    Done,
    InvalidToken,
    WeakPassword,
    UnknownUser
}

/// <summary>
/// The two emailed links: "confirm this is your address" and "choose a new password".
///
/// Both follow the same shape. A random token is generated, only its hash is stored, it expires,
/// and the consume is a single atomic statement, so a link works exactly once. Nothing here trusts
/// a caller's claim about who they are: the token is the only credential.
/// </summary>
public sealed class EmailAuthService
{
    private readonly IUserRepository _users;
    private readonly IEmailTokenRepository _tokens;
    private readonly ISessionRepository _sessions;
    private readonly IEmailSender _email;
    private readonly ISessionTokenService _tokenService;
    private readonly IPasswordHasher _hasher;
    private readonly IClock _clock;
    private readonly IEmailThrottle _throttle;
    private readonly IWelcomeNotice _welcome;
    private readonly EmailOptions _options;

    public EmailAuthService(
        IUserRepository users,
        IEmailTokenRepository tokens,
        ISessionRepository sessions,
        IEmailSender email,
        ISessionTokenService tokenService,
        IPasswordHasher hasher,
        IClock clock,
        IEmailThrottle throttle,
        IWelcomeNotice welcome,
        IOptions<EmailOptions> options)
    {
        _users = users;
        _tokens = tokens;
        _sessions = sessions;
        _email = email;
        _tokenService = tokenService;
        _hasher = hasher;
        _clock = clock;
        _throttle = throttle;
        _welcome = welcome;
        _options = options.Value;
    }

    private string Site => _options.AppBaseUrl.TrimEnd('/');

    // ------------------------------------------------------------------ verification

    /// <summary>Issues a fresh verification link and emails it. False when the account has no address.</summary>
    public async Task<bool> SendVerificationAsync(User user, string? ip, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(user.Email)) return false;
        if (user.EmailVerifiedAt is not null) return false;

        // The budget is checked before a token is issued, so a refused send leaves no live link
        // behind and the next allowed request is the only one that works.
        if (!_throttle.TryAcquire(user.Email, _clock.UtcNow)) return false;

        var token = _tokenService.CreateToken();
        var expiresAt = _clock.UtcNow.AddHours(Math.Max(_options.VerifyTokenHours, 1));

        await _tokens.IssueAsync(user.Id, EmailTokenPurposes.VerifyEmail, _tokenService.Hash(token), expiresAt, ip, ct);

        var link = EmailCopy.Link(Site, user.PreferredLanguage, $"/verify-email?token={Uri.EscapeDataString(token)}");
        var hours = Math.Max(_options.VerifyTokenHours, 1);
        var copy = EmailCopy.Build(
            user.PreferredLanguage,
            "Confirm your email address on Azbakeya",
            $"Hello {user.FullName},\n\nConfirm this address so buyers and sellers know the account is yours. The link works once and expires in {hours} hours.\n\nIf you did not create an Azbakeya account, ignore this message: nothing has changed.",
            "أكّد بريدك",
            "أهلاً بك في أزبكية. أكّد بريدك من الرابط أدناه ليصبح حسابك جاهزًا.",
            "Confirm my email address",
            link,
            "أكّد بريدي");
        await _email.SendAsync(new EmailMessage(user.Email, copy.Subject, copy.TextBody, copy.HtmlBody), ct);

        return true;
    }

    /// <summary>Spends a verification link. False when it is unknown, used or expired.</summary>
    public async Task<bool> ConfirmVerificationAsync(string? token, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(token)) return false;

        var userId = await _tokens.ConsumeAsync(
            _tokenService.Hash(token.Trim()), EmailTokenPurposes.VerifyEmail, _clock.UtcNow, ct);
        if (userId is not { } id) return false;

        var confirmed = await _users.SetEmailVerifiedAsync(id, _clock.UtcNow, ct);
        if (!confirmed) return false;

        // The bell's welcome, once per account: the claim inside it is what makes a second
        // confirmation - a new link, a re-confirm - say nothing.
        await _welcome.WelcomeAsync(id, ct);

        // The confirmation is done whether or not the welcome goes out, so a mail server that is
        // down cannot turn a spent link into a failed one.
        try
        {
            var user = await _users.FindByIdAsync(id, ct);
            if (user?.Email is not null)
            {
                var welcome = EmailCopy.Build(
                    user.PreferredLanguage,
                    "Your Azbakeya account is ready",
                    $"Hello {user.FullName},\n\nYour account is ready. List your first book, and listing is free.",
                    "حسابك جاهز",
                    "حسابك جاهز. اعرض أول كتاب، والعرض مجاني.",
                    "List a book",
                    EmailCopy.Link(Site, user.PreferredLanguage, "/sell"),
                    "اعرض كتابًا");
                await _email.SendAsync(new EmailMessage(user.Email, welcome.Subject, welcome.TextBody, welcome.HtmlBody), ct);
            }
        }
        catch
        {
            // Nothing to do: the address is confirmed either way.
        }

        return true;
    }

    // ------------------------------------------------------------------ password reset

    /// <summary>
    /// Always the same outcome, whether or not the address has an account: the caller returns the
    /// same message either way, so this endpoint cannot be used to find out who is registered.
    /// </summary>
    public async Task RequestPasswordResetAsync(string? email, string? ip, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(email)) return;

        var user = await _users.FindByEmailAsync(email.Trim(), ct);
        if (user?.Email is null) return;

        // Same budget as the confirmation link: a reset form cannot be used to fill an inbox, and
        // the answer to the caller stays identical either way.
        if (!_throttle.TryAcquire(user.Email, _clock.UtcNow)) return;

        var token = _tokenService.CreateToken();
        var minutes = Math.Max(_options.ResetTokenMinutes, 5);
        var expiresAt = _clock.UtcNow.AddMinutes(minutes);

        await _tokens.IssueAsync(user.Id, EmailTokenPurposes.ResetPassword, _tokenService.Hash(token), expiresAt, ip, ct);

        var link = EmailCopy.Link(Site, user.PreferredLanguage, $"/reset-password?token={Uri.EscapeDataString(token)}");
        var copy = EmailCopy.Build(
            user.PreferredLanguage,
            "Choose a new Azbakeya password",
            $"Hello {user.FullName},\n\nSomeone asked to reset the password on this address. The link works once and expires in {minutes} minutes. Choosing a new password signs out every other device.",
            "تغيير كلمة المرور",
            "طلبت تغيير كلمة المرور. الرابط أدناه صالح لساعة واحدة. إن لم تطلبه، تجاهل هذه الرسالة.",
            "Choose a new password",
            link,
            "اختر كلمة مرور جديدة");
        await _email.SendAsync(new EmailMessage(user.Email, copy.Subject, copy.TextBody, copy.HtmlBody), ct);
    }

    /// <summary>
    /// Spends a reset link and sets the new password. Every existing session is revoked in the same
    /// call, because a reset usually means the old password is not trusted any more.
    /// </summary>
    public async Task<PasswordResetStatus> ResetPasswordAsync(string? token, string? password, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(token)) return PasswordResetStatus.InvalidToken;

        var problem = AuthValidator.ValidatePassword(password);
        if (problem is not null) return PasswordResetStatus.WeakPassword;

        var userId = await _tokens.ConsumeAsync(
            _tokenService.Hash(token.Trim()), EmailTokenPurposes.ResetPassword, _clock.UtcNow, ct);
        if (userId is not { } id) return PasswordResetStatus.InvalidToken;

        var updated = await _users.SetPasswordHashAsync(id, _hasher.Hash(password!), ct);
        if (!updated) return PasswordResetStatus.UnknownUser;

        await _sessions.RevokeAllForUserAsync(id, _clock.UtcNow, ct);
        return PasswordResetStatus.Done;
    }
}
