-- 034_instagram_contact.sql
--
-- Instagram is a contact channel a seller can add, beside the WhatsApp number and the Facebook page.
--
-- Stored canonically, the same way the Facebook column is: the API reduces "nour", "@nour" and
-- "https://instagram.com/nour" to one shape before writing, so a page never has to guess what it was
-- given. Nullable and optional - most sellers will not fill it, and nothing about the site requires
-- it.
--
-- The check below is the column's own guard, so a value written by hand into the database is the same
-- shape the API writes, and a link to another site can never sit in a column the site renders as an
-- Instagram link.

alter table auth.users
  add column if not exists instagram_handle text;

alter table auth.users
  drop constraint if exists users_instagram_handle_shape;

alter table auth.users
  add constraint users_instagram_handle_shape
  check (instagram_handle is null or instagram_handle ~ '^https://www\.instagram\.com/[A-Za-z0-9._]{1,30}$');
