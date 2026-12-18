# Data retention

What the system deletes today, what it keeps, and what still needs a decision.

## Deleted automatically

| Data | Trigger | Where |
| --- | --- | --- |
| Processed outbox events | Older than 7 days | `core.run_housekeeping()`, called by the worker's daily job |
| OTP codes | Older than 1 day | Same |
| Session rows | Expired or revoked more than 7 days ago | Same |
| Orphaned R2 objects | Under `listings/`, not referenced by any photo row, older than 24 hours | `WorkerJobs.CleanupOrphanedUploadsAsync` |
| Expired listings | `expires_at` in the past and still ACTIVE | `WorkerJobs.ExpireListingsAsync` (status changes, the row stays) |
| Expired exchange proposals | `expires_at` in the past and still PENDING | `WorkerJobs.ExpireProposalsAsync` |

All of these run on a timer in the worker and are idempotent, so a restart or a missed tick changes
nothing except the delay.

## Kept with no expiry (a gap, not a decision)

- `chat.messages` — every message ever sent.
- `catalog.listing_daily_views`, `chat.external_contact_clicks` — analytics rows that only grow.
- `exchange.proposals` and `proposal_offered_items` — completed and cancelled swaps stay forever.
- `moderation.listing_reports` and `moderation.actions` — the trust-and-safety record.
- `notifications.notifications` — every in-app notification.
- `ads.ad_events` — raw partitions exist for the current month and the next two; nothing drops the
  old ones even though the schema comment says the worker should drop them after ~90 days.
- `auth.users` — accounts are never deleted, only suspended or banned.

## Proposed schedule (needs a decision, not implemented)

| Data | Proposed retention | Rationale |
| --- | --- | --- |
| Chat messages | 24 months after the last message in the conversation | Long enough for a dispute, short enough to be defensible |
| Exchange proposals | 24 months after completion | Same |
| Contact clicks | 12 months | Analytics only |
| Listing daily views | 24 months | Seller-facing history |
| Notifications | 6 months after read | No long-term value |
| Raw ad events | 90 days, with the daily rollup kept | The rollup is what billing needs |
| Moderation actions | 5 years | Accountability and legal defence |
| Reports | 24 months after resolution | Enough to spot repeat offenders |
| Banned accounts | Keep the row, purge the profile fields after 12 months | Ban evasion prevention vs minimisation |
| Sessions | Already 7 days past expiry | Correct as is |

None of this is in the code. Turning it into jobs is a small change; agreeing the numbers is a
decision for the owner and, for the rows that could matter in a dispute, for counsel.

## Deletion on request

There is no delete-account endpoint and no erasure procedure. Today an erasure request is handled by
an administrator with SQL, and it would leave listings, chat and moderation records behind because
of foreign keys and because nobody has decided what should happen to them.

**Counsel**: Egyptian data protection law gives data subjects rights of erasure and objection. What
the marketplace must keep (for example, a record that a transaction happened, or a ban) and for how
long needs a legal answer before an erasure procedure can be written honestly.
