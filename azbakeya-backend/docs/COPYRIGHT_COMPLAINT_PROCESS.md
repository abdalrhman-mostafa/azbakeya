# Copyright and trademark complaint process (draft)

**Not legal advice. Not reviewed by counsel. Not in force.**

The marketplace sells physical, mostly second-hand books. The realistic complaints are photocopied
editions, unauthorised translations, and counterfeit printings.

## What exists in code

- Any signed-in user can report a listing with reason `PIRATED_COPY` and free-text details. One report
  per user per listing. **Implemented.**
- A moderator can review the report and, if valid, hide the listing as HIDDEN_UNDER_REVIEW, or dismiss
  it. **Implemented.**
- Every decision is recorded in `moderation.actions` with the moderator's id and reason. **Implemented.**
- A listing can be restored. **Implemented.**

## What does not exist

- No public contact address for rights holders, no form, no ticket reference.
- No counter-notice path for the seller.
- No repeat-infringer register, and no automatic consequence for a seller whose listings are
  repeatedly hidden.
- No way to attach evidence to a report; the details field is text only.

## Process to run today (operational)

1. A rights holder emails the address published in the Terms with the listing URL, the work, and a
   statement that they own or represent the rights.
2. Support opens the listing, confirms it exists and is active.
3. Support files the report internally: sign in as a staff account and call
   `POST /api/moderation/reports` with `reason: "PIRATED_COPY"` and the complainant's reference in
   the details field, so the record links back.
4. A moderator reviews with `POST /api/moderation/admin/reports/{id}/review` with `valid: true` and a
   reason naming the complainant's reference.
5. Support tells the seller the listing was hidden and why, and offers the counter-notice route.
6. Support replies to the rights holder with the outcome.

**Gap**: steps 1, 5 and 6 are email and human memory. There is no record of the complainant's identity
inside the system, and no deadline tracking.

## Counter-notice (policy, not code)

A seller who believes a takedown was wrong may reply with evidence of lawful ownership, such as a
receipt from a licensed bookshop. A moderator then decides whether to restore. If the dispute cannot
be resolved, the listing stays hidden and the parties are told to resolve it between themselves. The
platform does not adjudicate ownership.

## Repeat infringers (policy, not code)

Three valid `PIRATED_COPY` takedowns against one account within twelve months should lead to a
suspension, and a fourth to a ban. Nothing counts this today; a moderator would have to query
`moderation.actions` by hand.

## Legal questions for counsel

1. What must Egyptian law see before a takedown is defensible: a statement of ownership, a penalty of
   perjury clause, both?
2. Does hiding a listing create any liability if the complaint was abusive, and what protects the
   platform then?
3. What are the notice duties toward the seller, and within what time?
4. Does a used-book marketplace carry any obligation to check for authorised editions at all?

None of these is answered here.
