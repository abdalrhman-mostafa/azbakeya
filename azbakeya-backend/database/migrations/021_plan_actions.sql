-- Plans, granted from the console.
--
-- A plan is what an account may keep published, and the console now grants and ends one by hand
-- until there is a payment provider. Those two decisions belong in the same audit trail as every
-- other moderation act, so the constraint has to hold them - without this the insert into
-- moderation.actions fails inside the grant's transaction and the plan is rolled back with it.
--
-- Written as its own migration rather than an edit to 020, because 020 may already have run on a
-- database, and a migration that has run does not run again. The constraint is replaced the same
-- way 011 and 020 did it, so this is safe to run twice.

do $$
declare
  existing text;
begin
  select conname into existing
    from pg_constraint
   where conrelid = 'moderation.actions'::regclass
     and contype = 'c'
     and pg_get_constraintdef(oid) like '%action_type%';

  if existing is not null then
    execute format('alter table moderation.actions drop constraint %I', existing);
  end if;
end $$;

alter table moderation.actions add constraint moderation_actions_action_type_check
  check (action_type in ('DISMISS_REPORT','HIDE_LISTING','RESTORE_LISTING','SUSPEND_USER','BAN_USER',
                         'DELETE_LISTING','DELETE_USER','EDIT_LISTING','GRANT_ADMIN','REVOKE_ADMIN',
                         'GRANT_PLAN','REVOKE_PLAN'));
