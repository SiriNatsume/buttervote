-- Expand the schema before the separately reviewed legacy-entry backfill.
-- The old relationship and winner columns remain nullable until migration
-- of the existing entries has been verified.
alter table public.hall_of_fame_entries rename column event_title to title_override;
alter table public.hall_of_fame_entries rename column description to work_name;

alter table public.hall_of_fame_entries
  add column result_id uuid unique references public.results(id) on delete restrict,
  add column reviewed_character_id uuid references public.characters(id) on delete set null,
  alter column title_override drop not null,
  alter column winner_name drop not null,
  alter column poster_path drop not null,
  alter column poster_mime_type drop not null,
  alter column poster_size drop not null,
  alter column thumbnail_path drop not null,
  alter column thumbnail_mime_type drop not null,
  alter column thumbnail_size drop not null,
  drop constraint hall_of_fame_entries_event_title_check,
  add constraint hall_of_fame_entries_title_override_check
    check (char_length(btrim(title_override)) between 1 and 160),
  add constraint hall_of_fame_entries_manual_poster_check
    check (
      num_nonnulls(poster_path, poster_mime_type, poster_size) in (0, 3)
      and num_nonnulls(thumbnail_path, thumbnail_mime_type, thumbnail_size) in (0, 3)
      and (thumbnail_path is null or poster_path is not null)
    ),
  add constraint hall_of_fame_entries_result_source_check
    check (result_id is null or num_nonnulls(contest_id, contest_group_id, page_id, winner_name) = 0);

comment on column public.hall_of_fame_entries.reviewed_character_id is
  'Character for whom the administrator reviewed the curated work name and custom poster. The current champion always comes from Result.';

-- Allow administrators to associate an additional legacy row during rollout.
-- New application writes use only the new fields.
create function buttervote_private.clear_hall_of_fame_legacy_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.result_id is not null then
    new.contest_id := null;
    new.contest_group_id := null;
    new.page_id := null;
    new.winner_name := null;
  end if;
  return new;
end;
$$;
create trigger clear_hall_of_fame_legacy_fields
before insert or update of result_id on public.hall_of_fame_entries
for each row execute function buttervote_private.clear_hall_of_fame_legacy_fields();
revoke all on function buttervote_private.clear_hall_of_fame_legacy_fields() from public, anon, authenticated, service_role;

revoke select on public.hall_of_fame_entries from public, anon, authenticated;
grant select, insert, update, delete on public.hall_of_fame_entries to service_role;

-- Only inspect placements beginning at rank 1; the existing
-- result_placements_result_rank_idx serves this per-result lookup.
create view buttervote_private.hall_of_fame_result_summary as
select r.id as result_id, r.title as result_title, r.status, r.revision,
  exists (select 1 from storage.objects o
    where o.bucket_id = 'result-images' and o.name = r.image_path) as has_image,
  first_place.occupants as first_place_count,
  coalesce(first_place.shared, false) as shared_first,
  c.id as character_id,
  coalesce(c.name_zh, p.display_name, root.name) as winner_name,
  coalesce(buttervote_private.character_work_names(c.metadata), array[]::text[]) as work_names,
  page.slug as page_slug,
  buttervote_private.tournament_homepage_group_id(r.tournament_id, false) as homepage_group_id
from public.results r
left join lateral (
  select count(*)::integer as occupants, bool_or(rank_to > 1) as shared
  from public.result_placements
  where result_id = r.id and rank_from = 1
) first_place on true
left join public.result_placements p on p.result_id = r.id
  and p.rank_from = 1 and p.rank_to = 1 and first_place.occupants = 1
left join public.tournament_entries e on e.id = p.tournament_entry_id
left join public.characters c on c.id = coalesce(e.character_id, p.character_id)
left join public.candidates root on root.id = e.root_candidate_id
left join public.site_pages page on page.id = r.page_id and page.visibility = 'public';

revoke all on buttervote_private.hall_of_fame_result_summary from public, anon, authenticated, service_role;

create view buttervote_private.hall_of_fame_available_posters as
select h.id,
  poster.name as poster_path,
  case when poster.id is not null then thumbnail.name end as thumbnail_path
from public.hall_of_fame_entries h
left join storage.objects poster on poster.bucket_id = 'hall-of-fame-posters' and poster.name = h.poster_path
left join storage.objects thumbnail on thumbnail.bucket_id = 'hall-of-fame-posters' and thumbnail.name = h.thumbnail_path;
revoke all on buttervote_private.hall_of_fame_available_posters from public, anon, authenticated, service_role;

create function public.get_hall_of_fame_poster_options(p_entry_id uuid default null)
returns table (id uuid, poster_path text, thumbnail_path text)
language sql stable security definer set search_path = '' as $$
  select p.* from buttervote_private.hall_of_fame_available_posters p
  where p_entry_id is null or p.id = p_entry_id;
$$;
revoke all on function public.get_hall_of_fame_poster_options(uuid) from public, anon, authenticated;
grant execute on function public.get_hall_of_fame_poster_options(uuid) to service_role;

create function public.get_hall_of_fame_result_options(p_result_id uuid default null)
returns table (
  result_id uuid, result_title text, status text, revision integer,
  has_image boolean, first_place_count integer, shared_first boolean,
  character_id uuid, winner_name text, work_names text[],
  page_slug text, homepage_group_id uuid
)
language sql stable security definer set search_path = '' as $$
  select s.* from buttervote_private.hall_of_fame_result_summary s
  where p_result_id is null or s.result_id = p_result_id
  order by s.result_title, s.result_id;
$$;

revoke all on function public.get_hall_of_fame_result_options(uuid) from public, anon, authenticated;
grant execute on function public.get_hall_of_fame_result_options(uuid) to service_role;

create function public.get_public_hall_of_fame()
returns table (
  id uuid, result_id uuid, event_title text, character_id uuid,
  winner_name text, work_name text, poster_path text, thumbnail_path text,
  result_revision integer, result_has_image boolean, page_slug text, homepage_group_id uuid
)
language sql stable security definer set search_path = '' as $$
  select h.id, s.result_id, coalesce(h.title_override, s.result_title),
    s.character_id, s.winner_name, h.work_name, a.poster_path, a.thumbnail_path,
    s.revision, s.has_image, s.page_slug, s.homepage_group_id
  from public.hall_of_fame_entries h
  join buttervote_private.hall_of_fame_result_summary s on s.result_id = h.result_id
  join buttervote_private.hall_of_fame_available_posters a on a.id = h.id
  where s.status = 'published'
    and s.first_place_count = 1 and not s.shared_first and s.character_id is not null
    and (a.poster_path is not null or s.has_image)
    and ((btrim(h.work_name) = '' and a.poster_path is null)
      or h.reviewed_character_id = s.character_id)
  order by h.sort_order, h.created_at, h.id;
$$;

revoke all on function public.get_public_hall_of_fame() from public, anon, authenticated;
grant execute on function public.get_public_hall_of_fame() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
