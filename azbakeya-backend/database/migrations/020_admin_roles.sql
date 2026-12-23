-- Admin roles, granted from the console.
--
-- Until now an administrator was made by a manual database change, with no record of who did it
-- (docs/SECURITY.md said so plainly). The console can now grant and revoke the role, so the audit
-- trail has to hold those two actions like it holds every other moderation act.
--
-- The constraint is replaced rather than extended in place, the same way 011 did it, so this
-- migration is safe to run twice.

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
                         'DELETE_LISTING','DELETE_USER','EDIT_LISTING','GRANT_ADMIN','REVOKE_ADMIN'));
