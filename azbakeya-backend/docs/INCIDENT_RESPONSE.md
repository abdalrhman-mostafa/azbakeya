# Incident response

This is a runbook for the people who operate Azbakeya. It describes what the code lets you do today
and where you will be working by hand. It is not a legal procedure; notification duties are marked
for counsel.

## Severity

| Level | Example | Response target |
| --- | --- | --- |
| 1 | Database or object storage compromised, credentials leaked, admin account taken over | Immediate, all hands |
| 2 | A user's account taken over, listing fraud at scale, payment records wrong | Same day |
| 3 | Single abusive listing, spam account, isolated bug in a feature | Within a week |
| 4 | Cosmetic or non-security defect | Normal backlog |

## What you can do right now, with the code that exists

1. **Suspend or ban an account**: `POST /api/moderation/admin/users/{id}/suspend` or `/ban` with an
   admin session. The user loses access on their very next request because the account status is
   re-read per request. Every action writes a `moderation.actions` row with the admin id and reason.
2. **Hide a listing**: `POST /api/moderation/admin/listings/{id}/hide`, and `/restore` to undo it.
3. **Review reports**: `GET /api/moderation/admin/reports?status=OPEN`, then
   `POST /api/moderation/admin/reports/{id}/review`.
4. **Revoke every session for a user**: there is no endpoint. Run
   `update auth.user_sessions set revoked_at = now() where user_id = '...' and revoked_at is null;`
   in the database. The next request from that user is 401.
5. **Rotate the R2 credentials**: change them in Cloudflare, then update `Storage:AccessKey` and
   `Storage:SecretKey` and restart the API and the worker.
6. **Rotate the database password**: change it in PostgreSQL, update `ConnectionStrings:Postgres` in
   every environment, restart both services.

## What you cannot do today (plan around it)

- No audit log of admin sign-ins, only of admin actions.
- No way to disable an admin account from the API other than suspending it like any user, which
  leaves the ADMIN claim intact but blocks sign-in.
- No log shipping or alerting, so detection is manual. Someone has to notice.
- No forensic snapshot tooling. Take a database dump before you clean anything up.

## Steps for a suspected account takeover (level 2)

1. Preserve evidence first: dump the affected user's `auth.user_sessions`, `chat.messages`,
   `moderation.actions` and the application logs for the window. Do not delete anything yet.
2. Revoke all sessions for the account with the SQL above.
3. Force a password reset by resetting the hash: there is no reset flow, so an administrator sets a
   new temporary hash and tells the user out of band. This is manual and is a known gap.
4. Review what the account did while compromised: listings created, messages sent, exchanges
   accepted. Undo what can be undone; a completed exchange cannot be undone by the system.
5. Write down what happened, when it was noticed, what was done, and by whom.

## Steps for leaked credentials (level 1)

1. Rotate the database password and the R2 keys, in that order.
2. Revoke all sessions: `update auth.user_sessions set revoked_at = now() where revoked_at is null;`
   This signs every user out, which is the correct trade after a leak.
3. Check `moderation.actions` and `auth.users` for rows that should not exist.
4. Assume the data was read. Treat the personal data inventory as the disclosure list.

## Notification duties

- **Counsel**: Egyptian Personal Data Protection Law (Law 151 of 2020) sets duties around personal
  data breaches, including notifying the Personal Data Protection Centre and affected individuals
  within a defined window. The exact triggers and deadlines are a legal question, and this document
  does not state them.
- **Operational**: whoever is on call must escalate to the owner the same day, and the owner decides
  whether to notify. Do not wait for a complete picture to escalate.

## After every incident

Write a short note: what happened, what the impact was, what was done, what is still missing. If the
answer is "we could not see it", the fix belongs in monitoring, not in this document.
