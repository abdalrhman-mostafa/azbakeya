-- 018_photo_read_path.sql
--
-- Photos are read through the API, not from the bucket.
--
-- A cover used to be stored as an absolute URL on the bucket's own host. That host serves nothing
-- to a browser: the bucket is private, so every one of them answered 403 AccessDenied and every
-- card in the catalogue showed a broken image. The API holds credentials for the bucket and streams
-- the object back, so the stored URL becomes a path on this site and no browser is sent to the
-- bucket at all.
--
-- Only the bucket's own host is rewritten. A cover on another site, such as Open Library, is a link
-- the page loads from there and is left exactly as it is.
--
-- Rewriting the URL does not create the object. Any row that pointed at a photo whose upload never
-- finished still points at nothing; the card falls back to its plate or its ISBN cover, and the
-- seller replaces the photo through the form.
--
-- Idempotent: a rewritten row no longer matches, so running this twice changes nothing.

update catalog.listings
   set cover_url = regexp_replace(cover_url,
         '^https?://azbakeya-photos\.s3\.[a-z0-9-]+\.amazonaws\.com/', '/api/uploads/', 'i')
 where cover_url ~* '^https?://azbakeya-photos\.s3\.[a-z0-9-]+\.amazonaws\.com/';

update catalog.listing_photos
   set image_url = regexp_replace(image_url,
         '^https?://azbakeya-photos\.s3\.[a-z0-9-]+\.amazonaws\.com/', '/api/uploads/', 'i')
 where image_url ~* '^https?://azbakeya-photos\.s3\.[a-z0-9-]+\.amazonaws\.com/';
