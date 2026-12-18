# Payment security

**Draft. Not reviewed by counsel.**

## Current state: no payments

- Azbakeya takes no money from anyone. There is no checkout, no card field, no wallet.
- The brief explicitly forbids buyer-to-seller payment inside the app: buyers and sellers arrange
  payment between themselves. The code reflects that; there is no escrow, no hold, no payout.
- `ads.campaigns` and `ads.subscriptions` exist and carry a `billing_status`. Nothing can move a
  campaign to ACTIVE unless that status is `PAID`, and no code path sets it. Activation returns 409
  with an explanation. **Implemented, deliberately.**
- `ads.payments` is ready to record a provider reference, an amount and a status, with a uniqueness
  constraint on `(provider, provider_ref)` so a webhook cannot be applied twice.

## What integration will require (not built)

1. A licensed Egyptian PSP. Paymob, Fawry and InstaPay are the providers named in the schema; choosing
   one is a commercial decision.
2. Server-side confirmation only: a redirect back to the site is not proof of payment. The payment row
   is written from a verified provider callback, checking the signature, then the campaign is marked
   PAID in the same transaction.
3. Idempotency: the unique constraint on `(provider, provider_ref)` already prevents double-applying
   the same callback.
4. Reconciliation: a daily job that compares provider settlement reports to `ads.payments`. Not built.
5. Refunds and chargebacks: no code path exists.

## Rules for whoever builds it

- Card data must never touch this codebase. Use the provider's hosted page or their SDK in the browser;
  a card number in our logs would be a serious incident.
- Never trust an amount from the client. The amount comes from the campaign or plan row on the server.
- Log the provider reference, never the card or the customer's full identity, in application logs.
- Give the payment callback its own rate limit and a signature check before it touches the database.

## Registration and compliance

- Accepting electronic payments in Egypt requires a merchant account with a licensed provider and
  adherence to the Central Bank of Egypt's rules on e-payments. That is a business registration step,
  not a code change. **Registration.**
- PCI DSS obligations follow from the provider's integration model; with a hosted page the scope is
  small, but it is still a real obligation. **Counsel / provider onboarding.**
- Invoicing and VAT treatment for advertising revenue needs an accountant and, for edge cases,
  counsel. **Counsel.**

## What this document must never imply

That the current system is payment-ready, PCI compliant, or able to take money. It cannot.
