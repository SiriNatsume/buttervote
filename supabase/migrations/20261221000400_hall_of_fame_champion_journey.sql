alter table public.hall_of_fame_entries
  add column champion_commentary text not null default '' check (char_length(champion_commentary) <= 2000),
  add column historical_journey jsonb not null default '[]'::jsonb
    check (jsonb_typeof(historical_journey) = 'array');

drop function public.get_hall_of_fame_result_options(uuid);
create function public.get_hall_of_fame_result_options(p_result_id uuid default null)
returns table (
  result_id uuid, result_title text, status text, revision integer,
  has_image boolean, first_place_count integer, shared_first boolean,
  character_id uuid, winner_name text, work_names text[],
  page_slug text, homepage_group_id uuid, tournament_id uuid
)
language sql stable security definer set search_path = '' as $$
  select s.*, r.tournament_id from buttervote_private.hall_of_fame_result_summary s
  join public.results r on r.id = s.result_id
  where p_result_id is null or s.result_id = p_result_id
  order by s.result_title, s.result_id;
$$;
revoke all on function public.get_hall_of_fame_result_options(uuid) from public, anon, authenticated;
grant execute on function public.get_hall_of_fame_result_options(uuid) to service_role;

drop function public.get_public_hall_of_fame();
create function public.get_public_hall_of_fame(p_entry_id uuid default null)
returns table (
  id uuid, result_id uuid, event_title text, character_id uuid,
  winner_name text, work_name text, poster_path text, thumbnail_path text,
  result_revision integer, result_has_image boolean, page_slug text, homepage_group_id uuid,
  name_original text, work_names text[], champion_commentary text, historical_journey jsonb,
  tournament_id uuid, tournament_entry_id uuid
)
language sql stable security definer set search_path = '' as $$
  select h.id, s.result_id, coalesce(h.title_override, s.result_title),
    s.character_id, s.winner_name, h.work_name, a.poster_path, a.thumbnail_path,
    s.revision, s.has_image, s.page_slug, s.homepage_group_id,
    c.name_original, s.work_names, h.champion_commentary,
    case when r.tournament_id is null then h.historical_journey else '[]'::jsonb end,
    r.tournament_id, placement.tournament_entry_id
  from public.hall_of_fame_entries h
  join buttervote_private.hall_of_fame_result_summary s on s.result_id = h.result_id
  join buttervote_private.hall_of_fame_available_posters a on a.id = h.id
  join public.results r on r.id = s.result_id
  join public.characters c on c.id = s.character_id
  join public.result_placements placement on placement.result_id = r.id
    and placement.rank_from = 1 and placement.rank_to = 1
  where (p_entry_id is null or h.id = p_entry_id)
    and s.status = 'published'
    and s.first_place_count = 1 and not s.shared_first and s.character_id is not null
    and (a.poster_path is not null or s.has_image)
    and ((btrim(h.work_name) = '' and a.poster_path is null
      and btrim(h.champion_commentary) = '' and (r.tournament_id is not null or h.historical_journey = '[]'::jsonb))
      or h.reviewed_character_id = s.character_id)
  order by h.sort_order, h.created_at, h.id;
$$;
revoke all on function public.get_public_hall_of_fame(uuid) from public, anon, authenticated;
grant execute on function public.get_public_hall_of_fame(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
