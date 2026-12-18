# Legal review checklist

Everything below needs an Egyptian lawyer. Nothing here has been reviewed, and Azbakeya must not be
described as compliant, licensed or registered until the relevant item is actually done.

Each item says what exists in code, so counsel knows whether they are reviewing a live behaviour or a
proposal.

## 1. The platform's own documents

| Document | Status in code | What counsel must decide |
| --- | --- | --- |
| Terms of Service | Registration records `accepted_terms` but no text is stored or versioned | The wording, and whether acceptance must be versioned per update |
| Privacy Policy | Not written beyond `docs/PRIVACY_DATA_INVENTORY.md` | What must be disclosed, in Arabic and English, and where the notice lives |
| Seller terms | Not written | Whether sellers are consumers or traders, and what that changes |
| Prohibited items policy | `docs/MARKETPLACE_POLICIES.md` draft | Whether the list matches Egyptian law on publications and copyright |
| Copyright and trademark process | `docs/COPYRIGHT_COMPLAINT_PROCESS.md` draft | Notice-and-takedown duties and safe-harbour conditions in Egypt |
| Cookie notice | The API sets a session cookie and a CSRF cookie, both strictly necessary | Whether consent is required for these; we believe not, but that is a legal call |

## 2. Registrations and filings

| Item | Status | Notes |
| --- | --- | --- |
| Commercial register | Not done | Any trading entity needs one |
| Tax card and VAT treatment | Not done | Marketplace commission is zero today, which affects the analysis |
| Personal data notification to the Personal Data Protection Centre | Not done | Required by Law 151/2020 in circumstances counsel must confirm |
| Payment services | Not applicable yet | No payment is taken; see `docs/PAYMENT_SECURITY.md` |
| Advertising sales | Not done | Selling ad campaigns may itself be a regulated activity depending on structure |

## 3. Consumer protection

- The seller sets the price and Azbakeya takes no commission. Counsel should confirm what that makes
  Azbakeya: a hosting platform, an intermediary, or something else with duties of its own.
- Distance-selling rules, the right of withdrawal, and who owes a refund when a book never arrives.
  The code deliberately has no escrow and no buyer protection, so this is entirely a policy question.
- Complaint handling: there is a report queue (`moderation.listing_reports`) but no formal complaint
  channel or response deadline.

## 4. Content and copyright

- Books are physical objects sold by their owner. Whether a marketplace of used books needs any
  licence, and what happens when a seller lists a photocopied edition, is a question for counsel.
- The schema has a `PIRATED_COPY` report reason and moderation can hide a listing. There is no
  formal notice-and-takedown register, no counter-notice, and no repeat-infringer policy in code.

## 5. Data protection

- Lawful basis for each processing purpose in `docs/PRIVACY_DATA_INVENTORY.md`.
- Cross-border transfer, since object storage is Cloudflare R2 and the database host may be outside
  Egypt.
- Retention periods proposed in `docs/DATA_RETENTION.md` are proposals, not decisions.
- Children: the Terms should set a minimum age. The code does not check age at all.

## 6. Employment and operations

- Who is the data controller: the company, or the individual running it.
- Who answers a police or court request for user data, and with what internal approval.
- Whether moderators are staff or contractors, and what that means for access to personal data.

## 7. What counsel should receive with this checklist

1. `docs/SECURITY.md` — what the code actually enforces.
2. `docs/PRIVACY_DATA_INVENTORY.md` — every personal data field and who can read it.
3. `docs/DATA_RETENTION.md` — what is deleted today and what is proposed.
4. `docs/MARKETPLACE_POLICIES.md` — the draft policy set.
5. The OpenAPI description at `/openapi/v1.json` when the API runs — the exact public surface.

## Standing instruction

No document in this repository may state or imply that Azbakeya is compliant with Egyptian law, is
registered with any authority, or has been reviewed by a lawyer. When an item above is completed,
record the date and who confirmed it, in this file.
