-- 006_seller_contact.sql
-- A buyer reaches a seller on WhatsApp or Facebook; the site builds those links from
-- auth.users.whatsapp_number and auth.users.facebook_url. Until now both columns were free text,
-- so a number typed as "0100 123 4567" produced a wa.me link that opened nothing, and a Facebook
-- value typed as a full URL produced "https://https://facebook.com/...".
--
-- This migration puts both columns into the one shape the link builders accept, then keeps them
-- there with a check constraint, so a bad value cannot be written again:
--
--   whatsapp_number  '+<country><number>', 8 to 15 digits, no spaces or punctuation
--   facebook_url     'https://www.facebook.com/<handle or path>'
--
-- The normalisation is idempotent: running this file twice leaves every row exactly as it was
-- after the first run.

-- ---------------------------------------------------------------- WhatsApp
-- 1. drop everything that is not a digit
-- 2. 00<cc>...      -> <cc>...
-- 3. 0<10 digits>   -> 20<9 digits>        (an Egyptian mobile typed locally: 01012345678)
-- 4. 1<9 digits>    -> 20<10 digits>       (the same number with the trunk 0 dropped)
-- 5. prefix '+'
update auth.users u
   set whatsapp_number = '+' || case
         when d.digits like '00%' then substr(d.digits, 3)
         when d.digits like '0%' and length(d.digits) = 11 then '20' || substr(d.digits, 2)
         when d.digits like '1%' and length(d.digits) = 10 then '20' || d.digits
         else d.digits
       end
  from (
        select id, regexp_replace(whatsapp_number, '[^0-9]', '', 'g') as digits
          from auth.users
         where whatsapp_number is not null
       ) d
 where u.id = d.id
   and d.digits <> '';

-- A number that still is not a dialable international number cannot be linked to, so it is
-- cleared rather than left in place pretending to work. The seller can set it again on /profile,
-- where the form now checks it before saving.
update auth.users
   set whatsapp_number = null
 where whatsapp_number is not null
   and whatsapp_number !~ '^\+[1-9][0-9]{7,14}$';

-- ---------------------------------------------------------------- Facebook
-- Strip the scheme, then a known Facebook host, then a leading @ and any surrounding slashes.
-- "https://facebook.com/x", "facebook.com/x", "www.fb.com/x", "@x" and "x" all become
-- "https://www.facebook.com/x".
update auth.users
   set facebook_url = 'https://www.facebook.com/' || btrim(
         regexp_replace(
           regexp_replace(
             regexp_replace(facebook_url, '^https?://', '', 'i'),
             '^(www\.|m\.|web\.|mbasic\.)?(facebook\.com|fb\.com|m\.me)/', '', 'i'),
           '^@+', ''),
         '/')
 where facebook_url is not null
   and btrim(facebook_url) <> '';

update auth.users
   set facebook_url = null
 where facebook_url is not null
   and facebook_url !~ '^https://www\.facebook\.com/[A-Za-z0-9._%/?=&-]+$';

-- ---------------------------------------------------------------- the invariants
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'users_whatsapp_e164') then
    alter table auth.users
      add constraint users_whatsapp_e164
      check (whatsapp_number is null or whatsapp_number ~ '^\+[1-9][0-9]{7,14}$');
  end if;

  if not exists (select 1 from pg_constraint where conname = 'users_facebook_url_canonical') then
    alter table auth.users
      add constraint users_facebook_url_canonical
      check (facebook_url is null or facebook_url ~ '^https://www\.facebook\.com/[A-Za-z0-9._%/?=&-]+$');
  end if;
end $$;

comment on column auth.users.whatsapp_number is
  'The number a buyer''s WhatsApp button opens: +<country><number>, 8 to 15 digits. Normalised on write.';
comment on column auth.users.facebook_url is
  'The seller''s Facebook profile as one canonical URL: https://www.facebook.com/<handle>. Normalised on write.';

-- Looking a seller's contact up by listing is the contact flow's read path.
create index if not exists users_contact_idx
  on auth.users (id)
  where whatsapp_number is not null or facebook_url is not null;
