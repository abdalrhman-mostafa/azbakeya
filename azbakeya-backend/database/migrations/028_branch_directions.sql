-- A branch can say how to reach it, in its owner's own words: which corner to turn at, what stands
-- opposite the door, which metro exit to take. A shop in a Cairo side street is not found from its
-- street address alone, and the person who knows the way is the one standing in it.
--
-- It is prose the shop writes, not a map: nothing here is geocoded, and the address, the hours and
-- this note are what a reader is given. Null means the shop has not written one yet, which is a
-- different thing from an empty line, and the page checks for exactly that.

alter table auth.bookstore_branches add column if not exists directions text;

-- The page prints this as a note under the address, so it stays a paragraph. The API refuses
-- anything longer with a field error, the same way it refuses a store description over 2000
-- characters; this constraint is the backstop for a write that skips the API.
alter table auth.bookstore_branches drop constraint if exists bookstore_branches_directions_len;
alter table auth.bookstore_branches
  add constraint bookstore_branches_directions_len
  check (directions is null or length(directions) <= 1200);
