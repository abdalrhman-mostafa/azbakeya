-- 019_clear_missing_covers.sql
--
-- The twelve covers whose photo never uploaded.
--
-- These twelve listings were created while production was running the build before the photo
-- upload was fixed, so the browser's PUT was refused and the cover URL was recorded anyway. The
-- API's own read route answers NoSuchKey for every one of them: there are no bytes, and there never
-- were. Left in place, each catalogue page fetches twelve objects that cannot exist, and every card
-- pays a round trip to the bucket before falling back to its plate.
--
-- Clearing the URL is what makes the fallback real: a listing with no cover renders its plate and
-- asks for nothing. The listings themselves, and their photo rows, are untouched.
--
-- This list is the result of asking the read route about every cover on the site on 22 Dec 2026:
-- thirteen listings, twelve of them on the bucket, none of the twelve present. It is deliberately a
-- fixed list rather than a rule, because only a request to the bucket can tell a missing object from
-- a present one, and a migration cannot make that request.
--
-- Idempotent: a cleared row no longer matches.

with gone(key) as (values
    ('listings/01a29956bd60782298c033560bc9755f/f60227bc959647568f8a6c0271bfe589.jpg'),
    ('listings/01a2995c0f667e54a77272e3121ade7d/2bff2e8c5196473899c3f90932a4e99c.jpg'),
    ('listings/01a2995fea4c7e88a867f79d521c4225/1c0f42db91e94927b598405087eec7b2.jpg'),
    ('listings/01a29965867a7468a09cdff801fe4c91/8dbd08c6d5b24789bc2e6ad49a063efd.jpg'),
    ('listings/01a29970676275cd98396b9904ac128b/b58c0e34a8f645789bf34bf19750ac7e.jpg'),
    ('listings/01a2997312a47cd6ba7080748ee27210/430f5957de1a4ffe9fcfcf1b35494ef0.jpg'),
    ('listings/01a29978a828748384b561bdb22cbebd/ac558db3db58451fbacee1251f6ca4c3.jpg'),
    ('listings/01a299812f9276c0a5a66ee9159732dc/5ae0b0006dce4bd1877a168df2d8c4a8.jpg'),
    ('listings/01a299828a36742780ba421abd5d4446/c3e96ceb43544cdd8bc886ba8c987015.jpg'),
    ('listings/01a29984f48175ab80d43c060901c154/4d14dd38a1204759a91ba6916f46a627.jpg'),
    ('listings/01a29986d3197c6c89d93b3534c76581/6475dbdb7202469783f1cedde0adac9d.jpg'),
    ('listings/01a299895195782e89fe10ed7c456e45/a9648929a8c44026b8ffb6fb7bc5ceb3.jpg')
)
update catalog.listings l
   set cover_url = null
  from gone g
 where l.cover_url = '/api/uploads/' || g.key
    or l.cover_url = 'https://azbakeya-photos.s3.eu-north-1.amazonaws.com/' || g.key;
