-- Admin powers that take something out of the world without losing the row.
--
-- Deleting a listing or an account is a timestamp, not a DELETE: every read filters it out, so it
-- is gone from the site exactly as if it had been removed, and a mistake is still recoverable by
-- clearing the column. The rows behind it (photos, reports, conversations, the audit trail) stay
-- intact, which a hard delete would either destroy or refuse because of the foreign keys.

alter table catalog.listings add column deleted_at timestamptz;
create index listings_live_created_idx on catalog.listings (created_at desc) where deleted_at is null;
create index listings_seller_live_idx  on catalog.listings (seller_id) where deleted_at is null;

alter table auth.users add column deleted_at timestamptz;
create index users_live_idx on auth.users (created_at desc) where deleted_at is null;

-- The audit trail gains the three actions that come with these powers.
alter table moderation.actions drop constraint if exists actions_action_type_check;
alter table moderation.actions add constraint actions_action_type_check
  check (action_type in ('DISMISS_REPORT','HIDE_LISTING','RESTORE_LISTING','SUSPEND_USER','BAN_USER',
                         'DELETE_LISTING','DELETE_USER','EDIT_LISTING'));
