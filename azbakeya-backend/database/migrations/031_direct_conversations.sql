-- A conversation is not always about a book.
--
-- A shop or an admin needs to be able to write to a person before that person has listed anything,
-- and a reader needs to write to a shop without first picking a book. Until now every thread hung off
-- catalog.listings, so that was impossible: listing_id was not null and the unique key was
-- (listing_id, buyer_id).
--
-- So the listing becomes optional, and a pair of people gets one direct thread. The partial index is
-- what makes "one direct thread per pair" true whatever order the two ids arrive in: the expression
-- index orders them, so (a,b) and (b,a) are the same key. Listing threads keep their own unique key,
-- untouched, so a buyer can still have one thread per book.
alter table chat.conversations alter column listing_id drop not null;

create unique index if not exists conversations_direct_pair_uq
  on chat.conversations (least(buyer_id, seller_id), greatest(buyer_id, seller_id))
  where listing_id is null;
