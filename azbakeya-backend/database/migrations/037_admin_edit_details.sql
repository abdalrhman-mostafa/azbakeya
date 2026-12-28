-- What an admin changed, not only which fields they touched.
--
-- moderation.actions already records who did it, when, and a reason naming the fields ("Edited
-- title, price."). That answers "who" and "when" but not "what it was before", which is the question
-- a seller asks when they dispute an edit. details keeps the old value beside the new one, field by
-- field, as the edit was made. Null for every action that predates this column and for the actions
-- that carry no before-and-after.
alter table moderation.actions add column if not exists details jsonb;

comment on column moderation.actions.details is
  'For an edit: {"field": {"from": <old>, "to": <new>}} as the admin made it. Null when the action has no before-and-after.';
