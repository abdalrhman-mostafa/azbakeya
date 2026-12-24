-- Reproducible load-test seed for Azbakeya (>= 5,000 listings across 27 governorates).
-- Safe to run on an already-migrated UTF-8 database.

-- 1. 25 verified seller accounts (20 individuals + 5 bookstores)
INSERT INTO auth.users (
  id, full_name, email, phone, password_hash, account_type, account_status,
  district_id, whatsapp_number, email_verified_at, onboarding_completed_at, preferred_language
)
SELECT
  ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid,
  'Load Seller ' || g,
  'load-seller-' || g || '@example.com',
  '+20100000' || lpad(g::text, 4, '0'),
  '$argon2id$v=19$m=19456,t=2,p=1$YWJjZGVmZ2hpamtsbW5vcA==$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXphYmNkZWY=',
  CASE WHEN g <= 20 THEN 'INDIVIDUAL' ELSE 'BOOKSTORE' END,
  'ACTIVE',
  (SELECT id FROM auth.districts ORDER BY id LIMIT 1),
  '+20100000' || lpad(g::text, 4, '0'),
  now(),
  now(),
  CASE WHEN g % 2 = 0 THEN 'ar' ELSE 'en' END
FROM generate_series(1, 25) AS g
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.bookstore_profiles (user_id, store_name, bio, verified_at)
SELECT
  ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid,
  'مكتبة أزبكية ' || g,
  'Bookstore seeded for load testing',
  now()
FROM generate_series(21, 25) AS g
ON CONFLICT (user_id) DO NOTHING;

-- 2. 5,200 active listings spread across all 27 governorates
WITH gov_district AS (
  SELECT DISTINCT ON (governorate_id) governorate_id, id AS district_id
  FROM auth.districts
  ORDER BY governorate_id, id
),
numbered_gov AS (
  SELECT governorate_id, district_id, row_number() OVER (ORDER BY governorate_id) AS rn,
         count(*) OVER () AS total_govs
  FROM gov_district
)
INSERT INTO catalog.listings (
  id, seller_id, seller_type, title, author_text, isbn_13, language, genre_id,
  governorate_id, district_id, listing_type, condition, description, price_egp,
  quantity, source_method, status, created_at
)
SELECT
  ('00000000-0000-0000-0002-' || lpad(g::text, 12, '0'))::uuid,
  ('00000000-0000-0000-0001-' || lpad((((g - 1) % 25) + 1)::text, 12, '0'))::uuid,
  CASE WHEN ((g - 1) % 25) + 1 <= 20 THEN 'INDIVIDUAL' ELSE 'BOOKSTORE' END,
  CASE
    WHEN g % 4 = 0 THEN 'ثُلاثيَّة القاهرة — كتاب ' || g
    WHEN g % 4 = 1 THEN 'أولاد حارتنا — طبعة ' || g
    WHEN g % 4 = 2 THEN 'The Cairo Trilogy Vol ' || g
    ELSE 'موسوعة الأدب العربي ' || g
  END,
  CASE WHEN g % 3 = 0 THEN 'نجيب محفوظ' ELSE 'طه حسين' END,
  NULL,
  CASE WHEN g % 4 = 2 THEN 'en' ELSE 'ar' END,
  ((g % 12) + 1)::smallint,
  ng.governorate_id,
  ng.district_id,
  CASE WHEN g % 5 = 0 THEN 'EXCHANGE' ELSE 'SALE' END,
  CASE (g % 4)
    WHEN 0 THEN 'NEW'
    WHEN 1 THEN 'LIKE_NEW'
    WHEN 2 THEN 'GOOD'
    ELSE 'ACCEPTABLE'
  END,
  'Load test copy #' || g,
  CASE WHEN g % 5 = 0 THEN NULL ELSE (40 + (g % 450))::numeric(10,2) END,
  1,
  'PHOTO_MANUAL',
  'ACTIVE',
  now() - (g || ' seconds')::interval
FROM generate_series(1, 5200) AS g
JOIN numbered_gov ng ON ng.rn = ((g - 1) % ng.total_govs) + 1
ON CONFLICT (id) DO NOTHING;

-- 3. 100 conversations & 400 messages
INSERT INTO chat.conversations (id, listing_id, buyer_id, seller_id, last_message_at)
SELECT
  ('00000000-0000-0000-0003-' || lpad(g::text, 12, '0'))::uuid,
  ('00000000-0000-0000-0002-' || lpad(g::text, 12, '0'))::uuid,
  ('00000000-0000-0000-0001-' || lpad((((g) % 25) + 1)::text, 12, '0'))::uuid,
  ('00000000-0000-0000-0001-' || lpad((((g - 1) % 25) + 1)::text, 12, '0'))::uuid,
  now() - (g || ' minutes')::interval
FROM generate_series(1, 100) AS g
ON CONFLICT DO NOTHING;

INSERT INTO chat.messages (conversation_id, sender_id, message_type, body, created_at)
SELECT
  c.id,
  CASE WHEN m % 2 = 0 THEN c.buyer_id ELSE c.seller_id END,
  'TEXT',
  'رسالة اختبار حمل رقم ' || m,
  now() - (m || ' minutes')::interval
FROM chat.conversations c
CROSS JOIN generate_series(1, 4) AS m
WHERE c.id::text LIKE '00000000-0000-0000-0003-%';

-- 4. 50 pending outbox rows (25 handled, 25 unimplemented push/email)
INSERT INTO core.outbox_events (event_type, aggregate_type, payload)
SELECT
  CASE WHEN g <= 25 THEN 'listing.expired' ELSE 'push.notification.send' END,
  CASE WHEN g <= 25 THEN 'listing' ELSE 'notification' END,
  jsonb_build_object('seed', g)
FROM generate_series(1, 50) AS g;

ANALYZE;
