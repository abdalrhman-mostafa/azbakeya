-- 015_message_limits_and_blocks.sql
--
-- Two things a marketplace needs before strangers arrive: a ceiling on how much one account can
-- say, and a way for a person to stop hearing from someone.
--
--   chat.blocks       one row per direction. A block is a person's own decision, takes effect on
--                     the next message, and is reversible by them.
--
-- The daily message caps are counted from chat.messages rather than kept in a counter table: the
-- rows are the truth, and one index makes the count cheap enough to run on every send.
--
-- Idempotent.

create table if not exists chat.blocks (
    blocker_id uuid not null references auth.users (id) on delete cascade,
    blocked_id uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (blocker_id, blocked_id),
    constraint blocks_not_self check (blocker_id <> blocked_id)
);

-- The direction that is read on every send: "did the person I am writing to block me".
create index if not exists blocks_blocked_idx on chat.blocks (blocked_id);

comment on table chat.blocks is
  'One row per block. Either direction stops a message; only the blocker can remove it.';

-- How many messages one sender has written since a moment, and how many of them went to one
-- person. Both counts are per day and both are answered by this index.
create index if not exists messages_sender_created_idx on chat.messages (sender_id, created_at desc);
