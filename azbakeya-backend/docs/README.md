# Azbakeya documents

Written while building the backend, describing what the code does and what is still missing. Every
document separates four things, and the distinction is the point:

- **Implemented** — behaviour in this repository, with tests where they exist.
- **Operational** — a procedure the administrators must run; the code does not enforce it.
- **Counsel** — needs review by an Egyptian lawyer.
- **Registration** — needs a permit, registration or filing with an authority.

Nothing here is legal advice, and nothing here may be read as saying Azbakeya is compliant,
registered or certified.

| Document | What it covers |
| --- | --- |
| [SECURITY.md](SECURITY.md) | Authentication, sessions, CSRF, rate limits, headers, what is missing |
| [THREAT_MODEL.md](THREAT_MODEL.md) | Assets, actors, the attacks that hold and the ones that do not |
| [PRIVACY_DATA_INVENTORY.md](PRIVACY_DATA_INVENTORY.md) | Every personal data field, who reads it, how long it stays |
| [DATA_RETENTION.md](DATA_RETENTION.md) | What is deleted automatically, and the retention proposals |
| [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) | Severity levels, what you can do with the current code, escalation |
| [LEGAL_REVIEW_CHECKLIST.md](LEGAL_REVIEW_CHECKLIST.md) | What counsel must decide, and what to send them |
| [MARKETPLACE_POLICIES.md](MARKETPLACE_POLICIES.md) | Draft seller and listing rules |
| [SELLER_VERIFICATION.md](SELLER_VERIFICATION.md) | What the verified badge means today, and should mean |
| [COPYRIGHT_COMPLAINT_PROCESS.md](COPYRIGHT_COMPLAINT_PROCESS.md) | Takedown process draft |
| [MARKETING_CONSENT.md](MARKETING_CONSENT.md) | Preferences in code, consent rules once sending exists |
| [PAYMENT_SECURITY.md](PAYMENT_SECURITY.md) | No payments today; what integration would require |
| [THIRD_PARTY_DATA_PROCESSORS.md](THIRD_PARTY_DATA_PROCESSORS.md) | Who holds data, and the missing agreements |
| [BUSINESS_REGISTRATION_CHECKLIST.md](BUSINESS_REGISTRATION_CHECKLIST.md) | Registrations and operational readiness, all blank |

## API documentation

The API publishes an OpenAPI document at `/openapi/v1.json` (development and production), generated
from the endpoints themselves. Open it with any OpenAPI viewer, or read the route table in the
project README for a quick summary.
