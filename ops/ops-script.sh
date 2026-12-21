#!/usr/bin/env bash
# Remove the two throwaway test accounts, and prove production is back to one administrator.
set -euo pipefail

pg=$(docker ps --format '{{.Names}}' | grep -i postgres | head -n1)
echo "postgres container: $pg"

docker exec -i "$pg" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<'SQL'
\echo '--- admins before:'
select count(*) as admins_before from auth.users where account_type = 'ADMIN' and deleted_at is null;

\echo '--- what the test accounts created:'
select
  (select count(*) from catalog.listings where seller_id in
     (select id from auth.users where email in ('azbakeya-test-admin-20261221T1428@example.com',
                                                'azbakeya-test-buyer-20261221T1428@example.com'))) as listings,
  (select count(*) from catalog.favorites where user_id in
     (select id from auth.users where email in ('azbakeya-test-admin-20261221T1428@example.com',
                                                'azbakeya-test-buyer-20261221T1428@example.com'))) as favorites,
  (select count(*) from auth.user_sessions where user_id in
     (select id from auth.users where email in ('azbakeya-test-admin-20261221T1428@example.com',
                                                'azbakeya-test-buyer-20261221T1428@example.com'))) as sessions;

delete from auth.user_sessions
 where user_id in (select id from auth.users
                    where email in ('azbakeya-test-admin-20261221T1428@example.com',
                                    'azbakeya-test-buyer-20261221T1428@example.com'));

delete from auth.users
 where email in ('azbakeya-test-admin-20261221T1428@example.com',
                 'azbakeya-test-buyer-20261221T1428@example.com');

\echo '--- admins after:'
select count(*) as admins_after from auth.users where account_type = 'ADMIN' and deleted_at is null;

\echo '--- every administrator left:'
select id, email, account_type, account_status from auth.users where account_type = 'ADMIN';

\echo '--- any test account left:'
select count(*) as test_accounts_left from auth.users where email like 'azbakeya-test-%@example.com';
SQL
