# Personal data inventory

Every personal data field the system stores, where it lives, why it exists, who can read it, and how
long it stays. Derived from the schema and the code, not from an intention.

Legend for **Status**: Implemented (in code) / Operational (a procedure) / Counsel (needs an Egyptian
lawyer's review) / Registration (needs a filing or permit).

## Data subjects

1. Registered individuals.
2. Bookstore accounts, including their branches.
3. Admins.
4. Non-registered visitors (no account, but their IP is logged and their views counted).

## Fields

| Data | Table.column | Why | Who can read it | Retention | Status |
| --- | --- | --- | --- | --- | --- |
| Full name | `auth.users.full_name` | Identify the seller or buyer; shown on store pages and in chat | The account owner; admins; counterpart in a chat (name only) | Life of the account | Implemented |
| Email | `auth.users.email` | Login, contact | Owner, admins | Life of the account | Implemented |
| Phone | `auth.users.phone` | Login identity, contact | Owner, admins | Life of the account | Implemented |
| WhatsApp number | `auth.users.whatsapp_number` | Buyer contact for a listing | Owner, admins; surfaced only where the owner chose to publish it | Life of the account | Implemented |
| Facebook URL | `auth.users.facebook_url` | Optional store contact | Owner, admins | Life of the account | Implemented |
| Password hash | `auth.users.password_hash` | Authentication | Nobody; verified only | Life of the account | Implemented |
| Session token hash | `auth.user_sessions.refresh_token_hash` | Keep a user signed in | Nobody; compared only | Deleted 7 days after expiry or revocation by `core.run_housekeeping()` | Implemented |
| User agent, IP | `auth.user_sessions.user_agent`, `ip_address` | Security review of sessions | Admins | Same as the session row | Implemented |
| District | `auth.users.district_id`, `catalog.listings.district_id` | Show the book nearby; filter by area | Public for listings, private for the account | Life of the listing | Implemented |
| Listing content and photos | `catalog.listings`, `catalog.listing_photos` | The marketplace itself | Public | Until deleted by the seller or expired | Implemented |
| Chat messages | `chat.messages.body` | Buyer and seller arranging a handover | The two participants, admins | Not deleted today | **Gap** |
| Favourites | `catalog.favorites` | The user's saved books | The owner only | Life of the account | Implemented |
| Listing views | `catalog.listing_daily_views` | Seller's own view count | Nobody yet; no endpoint returns it | Not deleted today | **Gap** |
| Contact clicks | `chat.external_contact_clicks` | Know which contact channel works | Admins | Not deleted today | **Gap** |
| Exchange proposals | `exchange.proposals`, `proposal_offered_items` | Record the swap | The two parties, admins | Not deleted today | **Gap** |
| Reports against a user | `moderation.listing_reports.reporter_id` | Trust and safety | Admins only; the reported seller never sees who reported them | Not deleted today | Implemented (visibility), **Gap** (retention) |
| Admin actions | `moderation.actions` | Accountability | Admins | Not deleted today | **Gap** |
| Notification content | `notifications.notifications` | In-app messages | The recipient | Not deleted today | **Gap** |
| Push tokens | `notifications.push_tokens.device_token` | Push delivery, once a provider exists | Nobody; used to send | Until removed by the device or user | Implemented (storage), no delivery yet |
| Notification preferences | `notifications.preferences` | Respect the user's channel choices | Owner, admins | Life of the account | Implemented |
| Ad impressions and clicks | `ads.ad_events` | Billing and reporting | Aggregated for the advertiser | Raw partitions are meant to be dropped after ~90 days; **no job does that yet** | **Gap** |
| Campaign budgets and payments | `ads.campaigns`, `ads.payments` | Advertising money | The bookstore, admins | Not deleted today | **Gap** |
| IP address in request logs | Application logs | Security and debugging | Whoever can read the logs | Depends on log retention, which is not configured | **Operational** |

## What is deliberately not collected

- No national ID, no date of birth, no gender, no address book.
- No location tracking: the app stores a district id, never coordinates for users.
- No payment card data: no provider is integrated, so no card number ever reaches this system.

## Third parties that receive data

| Recipient | What | Status |
| --- | --- | --- |
| Cloudflare R2 | Uploaded listing photos | Implemented, but not exercised in this environment |
| Whoever hosts the PostgreSQL database | Everything above | Operational |
| Push provider (FCM / APNs) | Would receive device tokens and notification text | Not integrated |
| Payment provider (Paymob / Fawry / InstaPay) | Would receive payment and identity data | Not integrated |

No analytics, no advertising pixels, no error-tracking SaaS is wired in.

## Rights and how they would be served today

- **Access**: an admin can export a user's rows with SQL. There is no self-service export. Operational.
- **Correction**: the user can edit name, WhatsApp and district through `PATCH /api/users/me` and the
  store profile endpoints. Email and phone cannot be changed. Implemented, partially.
- **Deletion**: there is no delete-account endpoint. Deleting a row cascades sessions, favourites and
  notifications, but listings, chat and moderation records would remain unless a deliberate
  procedure exists. **Gap.**
- **Portability**: no export format. **Gap.**

## Legal status

Egypt's Personal Data Protection Law (Law No. 151 of 2020) governs this data. Its executive
regulations, the notification/registration duties for controllers, and the rules for cross-border
transfer are matters for Egyptian counsel. Nothing in this repository has been reviewed against that
law, and no filing has been made. **Counsel / Registration.**

Two specific questions for counsel:

1. Does storing photos and chat messages of Egyptian users require a prior notification to the
   Personal Data Protection Centre, and in what form?
2. Is Cloudflare R2's storage location acceptable for this data, and what must the privacy notice say
   about it?
