create or replace function public.search_character_catalog(p_query text, p_page int default 1)
returns table (
  id uuid,
  name_zh text,
  name_original text,
  name_variants text[],
  avatar_path text,
  metadata jsonb
)
language sql
stable
set search_path = ''
as $$
  with term as (
    select btrim(coalesce(p_query, '')) as query
  ), pattern as (
    select query, replace(replace(replace(query, chr(92), chr(92) || chr(92)),
      '%', chr(92) || '%'), '_', chr(92) || '_') as escaped
    from term
  )
  select c.id, c.name_zh, c.name_original, c.name_variants, c.avatar_path, c.metadata
  from public.characters c
  cross join pattern p
  cross join lateral (
    select min(case
      when lower(n.name) = lower(p.query) then 0
      when n.name ilike p.escaped || '%' then 1
      else 2
    end) as rank
    from unnest(array[c.name_zh, c.name_original] || c.name_variants) as n(name)
    where n.name ilike '%' || p.escaped || '%'
  ) match
  where char_length(p.query) <= 100
    and c.search_text ilike '%' || p.escaped || '%'
    and match.rank is not null
  order by match.rank, c.name_zh, c.id
  offset ((least(greatest(coalesce(p_page, 1), 1), 1000) - 1) * 20)
  limit 21;
$$;

create or replace function public.update_character_profile(
  p_id uuid,
  p_expected_updated_at timestamptz,
  p_name_zh text,
  p_name_original text,
  p_name_variants text[],
  p_avatar_path text,
  p_metadata jsonb,
  p_external_refs jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(p_external_refs) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Character references must be an array';
  end if;

  update public.characters
  set name_zh = p_name_zh,
      name_original = p_name_original,
      name_variants = p_name_variants,
      avatar_path = p_avatar_path,
      metadata = p_metadata
  where id = p_id and updated_at = p_expected_updated_at;

  if not found then
    raise exception using errcode = 'P0002', message = 'Character revision was not found';
  end if;

  delete from public.character_external_refs current_ref
  where current_ref.character_id = p_id and not exists (
    select 1 from jsonb_to_recordset(p_external_refs) as next_ref(provider text, external_id text)
    where next_ref.provider = current_ref.provider and next_ref.external_id = current_ref.external_id
  );

  insert into public.character_external_refs (character_id, provider, external_id)
  select p_id, next_ref.provider, next_ref.external_id
  from jsonb_to_recordset(p_external_refs) as next_ref(provider text, external_id text)
  where not exists (
    select 1 from public.character_external_refs current_ref
    where current_ref.character_id = p_id
      and current_ref.provider = next_ref.provider and current_ref.external_id = next_ref.external_id
  )
  order by next_ref.provider, next_ref.external_id;

  return p_id;
end;
$$;

revoke all on function public.search_character_catalog(text, int) from public, anon, authenticated;
grant execute on function public.search_character_catalog(text, int) to service_role;
revoke all on function public.update_character_profile(uuid, timestamptz, text, text, text[], text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.update_character_profile(uuid, timestamptz, text, text, text[], text, jsonb, jsonb)
  to service_role;

notify pgrst, 'reload schema';
