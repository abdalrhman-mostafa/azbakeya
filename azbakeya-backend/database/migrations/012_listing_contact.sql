-- The contact channel belongs to the listing, not to the account.
--
-- It used to live only on auth.users, so publishing a second book with a different number rewrote
-- the number buyers saw on the first one, and a buyer could be sent to a number the seller entered
-- for a different book. Each listing now carries its own, and the account's number is only the
-- default a new listing starts from.

alter table catalog.listings add column whatsapp_number text;
alter table catalog.listings add column facebook_url text;
