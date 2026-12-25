# Authentication — sessions, CSRF, and what a request may do

How a request proves who it is, and how the API decides what that user may do. Written for an
engineer who has not touched this area yet.

## The shape

There are no JWTs. A request proves who it is with an HttpOnly cookie holding a random 256-bit
token; the database stores only its SHA-256, so a dump cannot be replayed. Everything else — who may
do what — is decided from claims rebuilt from the database on every request, not from anything the
client carries.

## Signing in

`POST /api/auth/login` reads the email, verifies the password against Argon2 (`AuthService.LoginAsync`),
and issues a session: a row in `auth.user_sessions` keyed by the token's hash, with an expiry from
`Auth:SessionDays` (30 by default), the user agent and the IP. The raw token goes back in
`azb_session`: HttpOnly, Secure outside Development, SameSite=Lax. Registration and the Google
callback end the same way.

## Every request

`SessionAuthenticationHandler` is the only authentication scheme. It takes the cookie, hashes it,
looks for a live session (`revoked_at` null, not expired), then re-reads the user row. That second
read is the important one: account status is checked per request, so a suspension takes effect on
the next click rather than at the next sign-in. From the row it builds the claims the rest of the
app reads: user id, name, `account_type`, `account_status`, `email_verified`, `created_at`,
`needs_onboarding`, and whether the account has a password at all (Google-only accounts do not).

## CSRF

A second cookie, `azb_csrf`, is readable by JavaScript; the same value must come back in
`X-CSRF-Token` on every unsafe `/api` request, compared in constant time. The token is not tied to
the session, so it is a double-submit guard against a cross-site form post, not a second credential.

`/api/auth/login`, `/api/auth/register`, `/api/auth/csrf` and the two Google routes are exempt
because they are how a visitor gets a token in the first place. The two upload routes are exempt for
a different reason: they are authorised by a one-time token in the URL, the same shape as a
presigned S3 URL, so there is no cookie authority for CSRF to protect.

## What a request may do

- **Anonymous** reads are open: the catalogue, a book page, a seller's card.
- **`RequireAuthorization()`** needs any signed-in user.
- **`Policies.VerifiedEmail`** needs `email_verified = true`. That is what gates the things that put
  a stranger in touch with a seller or put a book on the shelf: creating and updating a listing, the
  bulk import, and the routes that hand out a seller's phone.
- **`Policies.Admin`** needs `account_type = ADMIN` and guards `/admin`.

The verified-address rule is not a global gate on the app; it is applied where the risk is.

## The browser side

`azbakeya-frontend/src/lib/api.ts` is the only client: `credentials: "include"` on every call, a CSRF
token fetched from `/api/auth/csrf` on demand and cached, and one error shape (`ApiError`) carrying
the problem details the API returns. Server components use `apiGetServer`, which forwards the
visitor's cookie header explicitly, because a server-side fetch has no browser to do it.

## Where to change it

| Question | File |
| --- | --- |
| How a session is issued, expires and is revoked | `Modules/Azbakeya.Modules.Auth/AuthService.cs`, `src/Azbakeya.Infrastructure/Database/SessionRepository.cs` |
| What a request carries as claims | `src/Azbakeya.Api/Auth/SessionAuthenticationHandler.cs` |
| Who may reach a route | `src/Azbakeya.Api/Program.cs` (the policies, from about line 156) |
| Which requests need the CSRF header | `src/Azbakeya.Api/Middleware/SecurityMiddleware.cs` |
| Cookie and header names | `Modules/Azbakeya.Modules.Auth/AuthEndpoints.cs` |

If you add a claim, add it in the handler and read it in a policy, not in each endpoint.

## Two things that surprise people

Verifying an address takes effect without signing out, because the claim is rebuilt from the row on
the next request. And a revoked session fails on the next request even though the cookie is still in
the browser, which is why "sign out everywhere" is one update statement rather than a list of cookies
to expire.
