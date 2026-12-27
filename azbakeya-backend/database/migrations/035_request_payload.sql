-- 035_request_payload.sql
--
-- A request for several books is a message, so the books it names travel with the message.
--
-- The body is what both sides read: numbered books, the price as the seller typed it, a link each.
-- This column is the same thing as data, for the one place that needs to list a buyer's requests
-- without re-reading the words: the "my requests" view. Null on an ordinary message.
--
-- Nullable and additive: every existing message keeps working, and a message without a payload is
-- simply not a request.

alter table chat.messages
  add column if not exists payload jsonb;

create index if not exists chat_messages_requests_idx
  on chat.messages (sender_id, created_at desc)
  where payload is not null;
