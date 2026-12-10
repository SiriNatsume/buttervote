-- Authenticated users can also submit directly through PostgREST. Keep
-- existing drafts editable and enforce the requirement on new submissions.
create function buttervote_private.require_nomination_sources()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' or new.status <> 'pending' or new.selected_character_id is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'pending' and old.selected_character_id is null
    and old.proposed_character is not distinct from new.proposed_character then
    return new;
  end if;

  if jsonb_typeof(new.proposed_character->'refs') is distinct from 'array' then
    raise exception '新角色至少需要填写一个外部来源。';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(new.proposed_character->'refs') as refs(ref)
    where jsonb_typeof(ref->'external_id') = 'string' and (
      (ref->>'provider' in ('bangumi', 'anilist') and ref->>'external_id' ~ '^[1-9][0-9]*$')
      or (ref->>'provider' = 'vndb' and ref->>'external_id' ~ '^c[1-9][0-9]*$')
    )
  ) then
    raise exception '新角色至少需要填写一个有效的外部来源。';
  end if;

  return new;
end;
$$;

create trigger require_nomination_sources
before insert or update of status, proposed_character, selected_character_id on public.nominations
for each row execute function buttervote_private.require_nomination_sources();

revoke all on function buttervote_private.require_nomination_sources() from public, anon, authenticated;
