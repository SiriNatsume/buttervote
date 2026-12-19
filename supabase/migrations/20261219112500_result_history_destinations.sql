-- The preferred homepage displays the final result when enabled, with the
-- previously available public bracket as an alternative destination.
create function buttervote_private.tournament_homepage_group_id(p_tournament_id uuid, p_bracket_only boolean)
returns uuid language sql stable set search_path = '' as $$
  select settings.contest_group_id
  from public.contest_group_homepage_settings settings
  join public.tournaments t on t.id = settings.featured_tournament_id and t.status <> 'archived'
  where t.id = p_tournament_id and (
    (not p_bracket_only and settings.show_final_result)
    or (settings.show_bracket and exists (
      select 1 from public.tournament_matches m
      join public.contests c on c.id = m.contest_id and c.status <> 'draft' and c.archived_at is null
      where m.tournament_id = t.id and m.round in ('round_of_16', 'quarterfinal', 'semifinal', 'final', 'third_place')
    ))
  )
  order by (not p_bracket_only and settings.show_final_result) desc, settings.contest_group_id
  limit 1;
$$;
revoke all on function buttervote_private.tournament_homepage_group_id(uuid, boolean)
  from public, anon, authenticated, service_role;

create index contest_group_homepage_featured_result_idx
  on public.contest_group_homepage_settings(featured_tournament_id, contest_group_id)
  where show_final_result and featured_tournament_id is not null;

create or replace function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'title', r.title, 'event_date', r.event_date, 'status', r.status,
    'published_at', r.published_at, 'tournament_id', r.tournament_id, 'revision', r.revision,
    'has_image', r.image_path is not null, 'display_groups', r.display_groups,
    'homepage_group_id', buttervote_private.tournament_homepage_group_id(r.tournament_id, false),
    'rule_version', r.rule_version, 'page', case when page.id is not null then jsonb_build_object(
      'id', page.id, 'title', page.title, 'slug', page.slug, 'visibility', page.visibility
    ) end,
    'placements', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'character_id', c.id, 'character_name', c.name_zh, 'avatar_path', c.avatar_path,
        'tournament_entry_id', p.tournament_entry_id, 'rank_from', p.rank_from,
        'rank_to', p.rank_to, 'finish_stage', p.finish_stage, 'display_name', p.display_name,
        'name', coalesce(p.display_name, c.name_zh, root.name, '参赛者')
      ) order by p.rank_from, p.rank_to, coalesce(p.display_name, c.name_zh, root.name), p.id), '[]')
      from public.result_placements p
      left join public.tournament_entries e on e.id = p.tournament_entry_id
      left join public.characters c on c.id = coalesce(e.character_id, p.character_id)
      left join public.candidates root on root.id = e.root_candidate_id
      where p.result_id = r.id
    )
  )
  from public.results r left join public.site_pages page on page.id = r.page_id
    and (not p_published_only or page.visibility = 'public')
  where r.id = p_result_id and (not p_published_only or r.status = 'published');
$$;

drop function public.get_public_character_placements(uuid);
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
  bracket_group_id uuid,
  homepage_group_id uuid,
  has_image boolean,
  revision integer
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
    page.slug, page.title,
    buttervote_private.tournament_homepage_group_id(r.tournament_id, true),
    buttervote_private.tournament_homepage_group_id(r.tournament_id, false),
    r.image_path is not null, r.revision
  from placements p
  join public.results r on r.id = p.result_id and r.status = 'published'
  left join public.site_pages page on page.id = r.page_id and page.visibility = 'public'
  order by r.event_date desc nulls last, r.title desc, r.id;
$$;
revoke all on function public.get_public_character_placements(uuid) from public, anon, authenticated;
grant execute on function public.get_public_character_placements(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
