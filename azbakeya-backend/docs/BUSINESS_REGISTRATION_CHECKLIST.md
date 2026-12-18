# Business registration and readiness checklist

**Nothing on this list has been done. This file exists so the gap is visible, not to imply progress.**

## Company and tax

| Item | Status | Notes |
| --- | --- | --- |
| Legal entity formed | Not done | Needed before any contract, including a PSP or a hosting agreement |
| Commercial register entry | Not done | |
| Tax card | Not done | |
| VAT registration and treatment | Not done | Zero commission today changes the analysis; advertising revenue does not |
| Corporate bank account | Not done | Required to receive settlements from a payment provider |
| Accounting and bookkeeping | Not done | Advertising revenue and refunds need records |

## Data protection

| Item | Status | Notes |
| --- | --- | --- |
| Notification to the Personal Data Protection Centre | Not done | Law 151/2020; scope and form for counsel |
| Privacy notice published | Not done | Inventory exists in `docs/PRIVACY_DATA_INVENTORY.md` |
| Data processing agreements with processors | Not done | See `docs/THIRD_PARTY_DATA_PROCESSORS.md` |
| Internal access policy for user data | Not done | Who may read chat messages, and when |

## Payments and advertising

| Item | Status | Notes |
| --- | --- | --- |
| Merchant account with a licensed PSP | Not done | Paymob / Fawry / InstaPay |
| Refund and chargeback policy | Not done | No code path exists either |
| Ad sales terms and invoicing | Not done | `ads.plans` has no rows; no plan has been priced |

## Platform operations

| Item | Status | Notes |
| --- | --- | --- |
| Support inbox and response promise | Not done | The Terms must state one |
| Moderation staffing and escalation | Not done | The tools exist (`docs/SECURITY.md`), the people do not |
| Seller verification procedure | Not done | Manual process sketched in `docs/SELLER_VERIFICATION.md` |
| Copyright complaint address | Not done | Process sketched in `docs/COPYRIGHT_COMPLAINT_PROCESS.md` |
| Incident response owner | Not done | Runbook exists in `docs/INCIDENT_RESPONSE.md` |
| Backups and restore drill | Not done | No backup policy configured anywhere |

## Technical readiness that is also a business gate

| Item | Status |
| --- | --- |
| HTTPS with a real certificate | Not configured; the API assumes it terminates in front |
| Domain and DNS | Not configured |
| Production database with a managed host | Not configured |
| Object storage bucket and CORS | Not configured; no R2 credentials exist in this environment |
| Log retention and monitoring | Not configured |
| Load test | Never run |

## How to use this file

Work top to bottom. When an item is genuinely done, record the date and who did it in the row, and
do not mark it done because a document describing it exists. Nothing in this repository should ever
state that Azbakeya is registered, licensed or compliant while any row above is blank.
