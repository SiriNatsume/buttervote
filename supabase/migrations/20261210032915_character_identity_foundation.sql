create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

create or replace function buttervote_private.valid_character_metadata(p_metadata jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_metadata) is distinct from 'object'
    or jsonb_typeof(p_metadata->'works') is distinct from 'array'
    or jsonb_typeof(p_metadata->'voice_actors') is distinct from 'array'
    or (p_metadata ? 'description' and jsonb_typeof(p_metadata->'description') <> 'string')
  then
    return false;
  end if;

  return jsonb_array_length(p_metadata->'works') > 0
    and not exists (
      select 1
      from jsonb_array_elements(p_metadata->'works') as works(item)
      where jsonb_typeof(item) <> 'object'
        or jsonb_typeof(item->'name') is distinct from 'string'
        or item->>'name' !~ '[^[:space:]]'
        or (item ? 'vndb_id' and (
          jsonb_typeof(item->'vndb_id') <> 'string' or item->>'vndb_id' !~ '^v[1-9][0-9]*$'
        ))
    )
    and not exists (
      select 1
      from jsonb_array_elements(p_metadata->'voice_actors') as actors(item)
      where jsonb_typeof(item) <> 'object'
        or jsonb_typeof(item->'name') is distinct from 'string'
        or item->>'name' !~ '[^[:space:]]'
        or (item ? 'vndb_id' and (
          jsonb_typeof(item->'vndb_id') <> 'string' or item->>'vndb_id' !~ '^s[1-9][0-9]*$'
        ))
    );
end;
$$;

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  name_zh text not null check (name_zh ~ '[^[:space:]]'),
  name_original text check (name_original ~ '[^[:space:]]'),
  name_variants text[] not null default '{}'
    check (coalesce(array_ndims(name_variants), 1) = 1 and array_position(name_variants, null) is null),
  avatar_path text,
  metadata jsonb not null check (buttervote_private.valid_character_metadata(metadata)),
  search_text text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function buttervote_private.set_character_search_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_text := concat_ws('|', new.name_zh, new.name_original, array_to_string(new.name_variants, '|'));
  return new;
end;
$$;

create trigger set_character_search_text
before insert or update on public.characters
for each row execute function buttervote_private.set_character_search_text();

create trigger set_characters_updated_at
before update on public.characters
for each row execute function public.set_updated_at();

do $$
declare
  extension_schema text;
begin
  select n.nspname into strict extension_schema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  execute format(
    'create index characters_search_text_idx on public.characters using gin (search_text %I.gin_trgm_ops)',
    extension_schema
  );
end;
$$;

create table public.character_external_refs (
  provider text not null,
  external_id text not null,
  character_id uuid not null references public.characters(id) on delete restrict,
  primary key (provider, external_id),
  check (
    (provider in ('bangumi', 'anilist') and external_id ~ '^[1-9][0-9]*$')
    or (provider = 'vndb' and external_id ~ '^c[1-9][0-9]*$')
  )
);

create index character_external_refs_character_id_idx on public.character_external_refs (character_id);
create unique index character_external_refs_one_vndb_per_character_idx
  on public.character_external_refs (character_id) where provider = 'vndb';

alter table public.characters enable row level security;
alter table public.character_external_refs enable row level security;
revoke all on public.characters, public.character_external_refs from public, anon, authenticated;
grant select, insert, update, delete on public.characters, public.character_external_refs to service_role;
revoke all on function buttervote_private.valid_character_metadata(jsonb) from public, anon, authenticated;
grant execute on function buttervote_private.valid_character_metadata(jsonb) to service_role;
revoke all on function buttervote_private.set_character_search_text() from public, anon, authenticated;

alter table public.tournament_entries
  add column character_id uuid references public.characters(id) on delete restrict,
  add constraint tournament_entries_tournament_character_key unique (tournament_id, character_id);

create index tournament_entries_character_id_idx on public.tournament_entries (character_id, tournament_id)
  where character_id is not null;

alter table public.candidates
  add column tournament_entry_id uuid references public.tournament_entries(id) on delete set null,
  add column direct_character_id uuid references public.characters(id) on delete restrict,
  add constraint candidates_character_binding_check check (num_nonnulls(tournament_entry_id, direct_character_id) <= 1);

create unique index candidates_contest_tournament_entry_idx on public.candidates (contest_id, tournament_entry_id)
  where tournament_entry_id is not null;
create index candidates_tournament_entry_id_idx on public.candidates (tournament_entry_id)
  where tournament_entry_id is not null;
create index candidates_direct_character_id_idx on public.candidates (direct_character_id)
  where direct_character_id is not null;

alter table public.nominations
  add column selected_character_id uuid references public.characters(id) on delete set null,
  add column proposed_character jsonb,
  add constraint nominations_character_selection_check check (
    num_nonnulls(selected_character_id, proposed_character) <= 1
    and (proposed_character is null or jsonb_typeof(proposed_character) = 'object')
  );

create index nominations_selected_character_id_idx on public.nominations (selected_character_id)
  where selected_character_id is not null;

notify pgrst, 'reload schema';
