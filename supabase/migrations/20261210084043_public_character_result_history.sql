create index contest_group_homepage_featured_bracket_idx
  on public.contest_group_homepage_settings(featured_tournament_id, contest_group_id)
  where show_bracket and featured_tournament_id is not null;

-- Resolve both identity paths and the current public destinations in one snapshot.
create function public.get_public_character_placements(p_character_id uuid)
returns table (
  result_id uuid,
  title text,
  event_date date,
  published_at timestamptz,
  rank_from integer,
  rank_to integer,
  finish_stage text,
  page_slug text,
  page_title text,
  bracket_group_id uuid
)
language sql stable security definer set search_path = ''
as $$
  with placements as (
    select p.result_id, p.rank_from, p.rank_to, p.finish_stage
    from public.result_placements p
    where p.character_id = p_character_id
    union all
    select p.result_id, p.rank_from, p.rank_to, p.finish_stage
    from public.tournament_entries e
    join public.result_placements p on p.tournament_entry_id = e.id
    where e.character_id = p_character_id
  )
  select r.id, r.title, r.event_date, r.published_at, p.rank_from, p.rank_to, p.finish_stage,
    page.slug, page.title, bracket.contest_group_id
  from placements p
  join public.results r on r.id = p.result_id and r.status = 'published'
  left join public.site_pages page on page.id = r.page_id and page.visibility = 'public'
  left join public.tournaments t on t.id = r.tournament_id and t.status <> 'archived'
  left join lateral (
    select settings.contest_group_id
    from public.contest_group_homepage_settings settings
    where settings.featured_tournament_id = t.id and settings.show_bracket
      and exists (
        select 1 from public.tournament_matches m
        join public.contests c on c.id = m.contest_id and c.status <> 'draft' and c.archived_at is null
        where m.tournament_id = t.id and m.round in ('round_of_16', 'quarterfinal', 'semifinal', 'final', 'third_place')
      )
    order by settings.contest_group_id
    limit 1
  ) bracket on true
  order by coalesce(r.event_date, (r.published_at at time zone 'Asia/Shanghai')::date) desc,
    r.published_at desc, r.id;
$$;

revoke all on function public.get_public_character_placements(uuid) from public, anon, authenticated;
grant execute on function public.get_public_character_placements(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
