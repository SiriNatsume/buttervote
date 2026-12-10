create function buttervote_private.character_work_names(p_metadata jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select array(
    select work->>'name'
    from jsonb_array_elements(p_metadata->'works') with ordinality as item(work, position)
    order by position
  );
$$;

create function buttervote_private.character_work_search_text(p_metadata jsonb)
returns text language sql immutable set search_path = '' as $$
  select array_to_string(buttervote_private.character_work_names(p_metadata), '|');
$$;

do $$
declare
  extension_schema text;
begin
  select n.nspname into strict extension_schema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  execute format(
    'create index characters_work_search_idx on public.characters using gin (buttervote_private.character_work_search_text(metadata) %I.gin_trgm_ops)',
    extension_schema
  );
end;
$$;

create function buttervote_private.escape_character_search_term(p_term text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(p_term, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_');
$$;

create function buttervote_private.character_search_rank(p_fields text[], p_term text, p_escaped text)
returns integer language sql immutable set search_path = '' as $$
  select min(case when lower(field) = lower(p_term) then 0 when field ilike p_escaped || '%' then 1 else 2 end)
  from unnest(p_fields) as fields(field)
  where field ilike '%' || p_escaped || '%';
$$;

create function buttervote_private.find_character_catalog(p_name text, p_work text, p_page integer)
returns setof public.characters language sql stable set search_path = '' as $$
  with terms as (
    select btrim(coalesce(p_name, '')) as name, btrim(coalesce(p_work, '')) as work
  ), patterns as (
    select name, work, buttervote_private.escape_character_search_term(name) as name_pattern,
      buttervote_private.escape_character_search_term(work) as work_pattern
    from terms
  )
  select c.*
  from public.characters c
  cross join patterns p
  cross join lateral (
    select case when p.name = '' then 0 else buttervote_private.character_search_rank(
      array[c.name_zh, c.name_original] || c.name_variants, p.name, p.name_pattern
    ) end as name_rank,
    case when p.work = '' then 0 else buttervote_private.character_search_rank(
      buttervote_private.character_work_names(c.metadata), p.work, p.work_pattern
    ) end as work_rank
  ) match
  where char_length(p.name) <= 100 and char_length(p.work) <= 100
    and (p.name = '' or c.search_text ilike '%' || p.name_pattern || '%')
    and (p.work = '' or buttervote_private.character_work_search_text(c.metadata) ilike '%' || p.work_pattern || '%')
    and match.name_rank is not null and match.work_rank is not null
  order by match.name_rank, match.work_rank, c.name_zh, c.id
  offset ((least(greatest(coalesce(p_page, 1), 1), 1000) - 1) * 20)
  limit 21;
$$;

-- The nomination catalog retains its existing input, fields, and name matching order.
create or replace function public.search_character_catalog(p_query text, p_page int default 1)
returns table (
  id uuid, name_zh text, name_original text, name_variants text[], avatar_path text, metadata jsonb
)
language sql stable set search_path = '' as $$
  select c.id, c.name_zh, c.name_original, c.name_variants, c.avatar_path, c.metadata
  from buttervote_private.find_character_catalog(p_query, '', p_page) c;
$$;

create function public.search_character_directory(p_name text, p_work text, p_page int default 1)
returns table (
  id uuid, name_zh text, name_original text, name_variants text[], avatar_path text, work_names text[]
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name_zh, c.name_original, c.name_variants, c.avatar_path,
    buttervote_private.character_work_names(c.metadata)
  from buttervote_private.find_character_catalog(p_name, p_work, p_page) c;
$$;

revoke all on function buttervote_private.character_work_names(jsonb),
  buttervote_private.character_work_search_text(jsonb),
  buttervote_private.escape_character_search_term(text),
  buttervote_private.character_search_rank(text[], text, text),
  buttervote_private.find_character_catalog(text, text, integer)
  from public, anon, authenticated;
grant execute on function buttervote_private.character_work_names(jsonb),
  buttervote_private.character_work_search_text(jsonb),
  buttervote_private.escape_character_search_term(text),
  buttervote_private.character_search_rank(text[], text, text),
  buttervote_private.find_character_catalog(text, text, integer) to service_role;

revoke all on function public.search_character_directory(text, text, integer) from public, anon, authenticated;
grant execute on function public.search_character_directory(text, text, integer) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
