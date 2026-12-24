# Azbakeya Load Tests (`k6`)

Reproducible load-test suite using `grafana/k6:latest` against an ephemeral Postgres 16 + API + Frontend stack.

1. Apply migrations (`001`..`020`) to an empty UTF-8 database (`C.UTF-8`).
2. Seed `>= 5,200` listings across all 27 governorates, 25 accounts, 100 conversations, 400 messages, and 50 outbox rows:
   ```bash
   docker exec -i <pg-container> psql -U postgres -d azbakeya < tests/load/seed.sql
   ```
3. Run scenarios via `grafana/k6:latest` on the same Docker network:
   - `01-browse.js`: Browse with filters (`p95 < 500ms`, `p99 < 1s`, `errors < 0.1%`, zero 5xx).
   - `02-book-read.js`: Book API + SSR page read (`p95 < 500ms`, `p99 < 1s`, `errors < 0.1%`, zero 5xx).
   - `03-concurrent-publish.js`: 20 VUs concurrently creating & publishing listings (`SESSION_COOKIE`, `DISTRICT_ID`).
   - `04-contact-message-burst.js`: Contact clicks + conversation + message burst (`BUYER_COOKIE`), followed by Worker outbox drain.
   - `05-pool-ceiling.js`: Ramps 45 VUs past `MaxPoolSize=20` (`200`/`429`/`503`, never `500`).
   - `06-rate-limiter.js`: Hammers `/api/auth/login` past `AuthPermitLimit=10`, checks `429` + `Retry-After` and unaffected public `/api/genres`.
