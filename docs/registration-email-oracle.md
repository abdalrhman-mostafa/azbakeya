# Registration answers whether an address already has an account

**Found:** security pass, 21 December 2026. **Status:** open, waiting on a product decision.

## What happens

`POST /api/auth/register` answers `409` when the address already has an account, and `201` with a
session when it does not. Anyone can therefore use the signup form to ask "does this person have an
Azbakeya account?", one address at a time. On a site that is small and local that is a privacy
question about its own sellers, not a theoretical one.

The endpoint is already behind the `auth` rate limit, so this is slow to do at scale, but it is
still a yes/no answer to a question the site should not answer.

## Why it was left alone

Every fix changes how signup feels, and signup is the first thing a new seller meets. That is the
owner's call, not an engineering one, so it waits for him.

## The three options

**1. Keep the oracle, keep the rate limit.** No change to the product. The address question stays
answerable, slowly. Costs: nothing in signup experience; the finding stays open.

**2. Same answer either way, no automatic sign-in.** Registration always answers "check your
email" and never signs anyone in; the confirmation link is what lets them in. This closes the hole
completely. Costs: a new seller has to open their inbox before they can list, and the current flow
(sign up, land signed in, start selling) becomes two steps. This is the most common shape for
marketplaces, and it also makes the confirmation email do real work instead of being optional.

**3. Same answer either way, sign-in kept for real signups only.** Registration always answers the
same words, but a new account is still signed in immediately. The response would have to be
identical in body and status, which means no session cookie in the duplicate case, and a client
that receives no session has to show "check your email" rather than "welcome". The cookie itself
still tells an attacker the answer, so this looks closed and is not.

## Recommendation

Option 2, when he is ready to change signup. Option 1 until then, with the rate limit kept tight.

## Where it lives

- `azbakeya-backend/Modules/Azbakeya.Modules.Auth/AuthEndpoints.cs`, the `register` handler.
- `azbakeya-backend/Modules/Azbakeya.Modules.Auth/AuthService.RegisterAsync`, which decides the
  409.
