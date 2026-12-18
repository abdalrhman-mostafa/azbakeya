# Marketplace policies (draft)

Draft rules for sellers and buyers. **Not legal advice, not reviewed, not in force.** Each section
marks what the code enforces today.

## 1. Who may sell

- An individual may list books they own. A bookstore may list stock and maintain branches.
- One account per person or business. **Enforced**: email and phone are unique.
- Sellers must be 18 or older. **Not enforced**: there is no age check anywhere.

## 2. What may be listed

Allowed: physical books, in any language, new or used, for sale or for exchange.

Not allowed, and each maps to a report reason the moderation queue understands:

| Prohibited | Report reason in code |
| --- | --- |
| Pirated, photocopied or unauthorised reproductions | `PIRATED_COPY` |
| A price that is not the real asking price (bait pricing) | `FAKE_PRICE` |
| A book already promised or sold to someone else | `ALREADY_SOLD` |
| Duplicate or promotional spam | `SPAM` |
| Sexually explicit, hateful or otherwise unlawful content | `INAPPROPRIATE` |

Also prohibited and **not** covered by a report reason today: weapons, drugs, forged documents,
personal data of third parties, and anything whose sale is restricted in Egypt. Moderators will have
to use `INAPPROPRIATE` and explain in the reason field.

## 3. Pricing

- The seller sets the price in EGP. Azbakeya never reformats, rounds or marks it up, and takes no
  commission. **Enforced**: `price_egp` is stored as entered and shown as stored.
- An EXCHANGE listing must have no price; SALE and BOTH must have one. **Enforced** in the validator
  and by a database check constraint.
- Cash difference in an exchange is agreed between the two people. **Enforced**: it is recorded on
  the proposal and may be positive, negative or zero.

## 4. Listing rules

- One book per listing; quantity is the number of copies. **Enforced**.
- Photos must be of the actual copy. No stock images. **Policy only**; nothing checks this.
- A listing may be reported once per user. **Enforced** by a unique constraint.
- Sellers must respond to a buyer within a reasonable time. **Policy only**; nothing measures it.

## 5. Exchanges

- Both sides must still own and offer the book at the moment of acceptance. **Enforced**: the accept
  transaction locks both listings and refuses if either is no longer ACTIVE.
- A book can be committed to only one accepted exchange. **Enforced** by two partial unique indexes.
- Once accepted, both listings are RESERVED and disappear from public search. **Enforced**.
- Completing an exchange marks both books EXCHANGED. **Enforced**; either party may mark it complete,
  which is a trust assumption worth revisiting.

## 6. Enforcement ladder

1. A valid report hides the listing as HIDDEN_UNDER_REVIEW. **Implemented.**
2. A moderator may restore it if the report was wrong. **Implemented.**
3. Repeated violations lead to suspension, then a ban. **Implemented** as account status changes.
4. Every action is recorded with a reason. **Implemented** in `moderation.actions`.

There is no appeal process in code. **Operational**: an appeal is an email to support, answered by a
human, and the moderator records the outcome.

## 7. What Azbakeya does not do

- It does not hold money, take a commission, or guarantee a transaction.
- It does not verify that a book exists, is legal, or matches its photos.
- It does not mediate a dispute beyond hiding a listing and suspending an account.

Those statements must appear in the Terms, in Arabic and English, before launch. **Counsel.**
