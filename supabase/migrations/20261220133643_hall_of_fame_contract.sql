-- Apply only after the separate Hall of Fame backfill has been verified.
set local lock_timeout = '5s';
lock table public.hall_of_fame_entries in access exclusive mode;

do $guard$
begin
  if exists (select 1 from public.hall_of_fame_entries where result_id is null) then
    raise exception 'Unlinked Hall of Fame entries remain; associate or review them before contracting the schema';
  end if;
end
$guard$;

drop trigger clear_hall_of_fame_legacy_fields on public.hall_of_fame_entries;
drop function buttervote_private.clear_hall_of_fame_legacy_fields();

alter table public.hall_of_fame_entries
  alter column result_id set not null,
  drop constraint hall_of_fame_entries_result_source_check,
  drop column contest_id,
  drop column contest_group_id,
  drop column page_id,
  drop column winner_name;

notify pgrst, 'reload schema';
