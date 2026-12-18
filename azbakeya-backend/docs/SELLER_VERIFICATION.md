# Seller verification

What "verified" means on Azbakeya today, and what it would take to mean something real.

## What exists in code

- `auth.bookstore_profiles.verified_at` and `verified_by` columns. When `verified_at` is set, the
  public store page reports `verified: true` and the UI shows a verified pill. **Implemented.**
- Nothing sets `verified_at`. There is no verification endpoint, no document upload, no queue.
- Individual sellers have no verification concept at all. The schema has no column for it.

So today the badge is a database flag that only a manual SQL update can set. That is honest but thin:
a badge nobody can earn is worse than no badge, because it implies a check that never happened.

## What the badge should mean (proposal)

A bookstore is verified when a human has seen:

1. A commercial register extract matching the store name.
2. A tax card or VAT certificate.
3. A physical address that matches at least one branch.
4. A phone number that answers, called by the reviewer.

For an individual, a lighter check: a phone number confirmed by OTP, plus a first successful
handover. That needs schema work (an individual verification table) and the OTP flow, which is not
built.

## Process to run today (operational, manual)

1. The store submits documents out of band, by email, to the address published in the Terms.
2. A reviewer checks the documents against the store profile fields already in the database.
3. A reviewer calls the branch phone number and confirms the address.
4. An administrator runs:
   `update auth.bookstore_profiles set verified_at = now(), verified_by = '<admin uuid>' where user_id = '<store uuid>';`
5. The reviewer records what was seen, when, and by whom, outside this repository.

**Gap**: step 5 is a spreadsheet today. It should be a table with the document type, the reviewer and
an expiry date, so a lapsed verification can be revoked.

## Handling of the documents

- Identity and commercial documents are personal and commercial data of a high sensitivity. They
  must not be stored in the same database as the marketplace, and must not go to R2 with the listing
  photos.
- Nothing in this codebase stores them, which is currently the safest property of this whole area:
  keep it that way until a reviewed storage plan exists.
- **Counsel**: whether holding copies of a commercial register and tax card requires a stated purpose
  and a retention limit in the privacy notice.

## Revocation

Today: an administrator sets `verified_at` back to null. There is no history of the change. Any
future implementation must keep the history, because "this store was verified when the fraud
happened" is exactly the fact a dispute turns on.

## What the badge must never say

It must not say or imply that Azbakeya guarantees the seller, the books, or the transaction. The
wording on the store page should describe what was checked and when. **Counsel** should approve that
wording.
