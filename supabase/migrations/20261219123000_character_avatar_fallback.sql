create function buttervote_private.can_read_public_candidate(p_candidate_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select coalesce((
    with recursive lineage as (
      select candidate.id, candidate.contest_id, candidate.inherited_from_candidate_id,
        array[candidate.id]::uuid[] as path, false as cycle_detected
      from public.candidates as candidate
      join public.contests as contest on contest.id = candidate.contest_id
      where candidate.id = p_candidate_id and candidate.is_active
        and contest.status <> 'draft' and contest.archived_at is null
      union all
      select source.id, source.contest_id, source.inherited_from_candidate_id,
        lineage.path || source.id, source.id = any(lineage.path)
      from lineage
      join public.candidates as source on source.id = lineage.inherited_from_candidate_id
      where not lineage.cycle_detected
    ),
    sources as materialized (
      select lineage.*, source.contest_id as source_contest_id
      from lineage left join public.candidates as source
        on source.id = lineage.inherited_from_candidate_id
    ),
    visibility as materialized (
      select * from public.get_contest_result_visibility(
        array(select distinct source_contest_id from sources where source_contest_id is not null), false
      )
    )
    select exists(select 1 from lineage) and not exists (
      select 1 from sources
      where cycle_detected or (inherited_from_candidate_id is not null and (
        source_contest_id is null or not exists (
          select 1 from visibility where contest_id = sources.source_contest_id and full_results_visible
        )
      ))
    )
  ), false);
$$;
revoke all on function buttervote_private.can_read_public_candidate(uuid) from public, anon, authenticated, service_role;

-- Keep the existing candidate policy and expose the public-only decision to
-- projections that must behave identically for anonymous and admin visitors.
create or replace function public.can_read_candidate(p_candidate_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or buttervote_private.can_read_public_candidate(p_candidate_id);
$$;

-- The root candidate normally has no inherited source. Check the joined rows
-- directly and evaluate lineage only for the exceptional inherited root.
create function buttervote_private.public_root_avatar_path(root public.candidates, poll public.contests)
returns text language sql stable set search_path = '' as $$
  select case when root.is_active and poll.status <> 'draft' and poll.archived_at is null
    and nullif(root.image_path, '') is not null
    and (root.inherited_from_candidate_id is null or buttervote_private.can_read_public_candidate(root.id))
    then root.image_path end;
$$;
revoke all on function buttervote_private.public_root_avatar_path(public.candidates, public.contests)
  from public, anon, authenticated, service_role;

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
        'id', p.id, 'character_id', c.id, 'character_name', c.name_zh, 'avatar_path', coalesce(buttervote_private.public_root_avatar_path(root, poll), nullif(c.avatar_path, '')),
        'work_names', buttervote_private.character_work_names(c.metadata),
        'tournament_entry_id', p.tournament_entry_id, 'rank_from', p.rank_from,
        'rank_to', p.rank_to, 'finish_stage', p.finish_stage, 'display_name', p.display_name,
        'name', coalesce(p.display_name, c.name_zh, root.name, '参赛者')
      ) order by p.rank_from, p.rank_to, coalesce(p.display_name, c.name_zh, root.name), p.id), '[]')
      from public.result_placements p
      left join public.tournament_entries e on e.id = p.tournament_entry_id
      left join public.characters c on c.id = coalesce(e.character_id, p.character_id)
      left join public.candidates root on root.id = e.root_candidate_id
      left join public.contests poll on poll.id = root.contest_id
      where p.result_id = r.id
    )
  )
  from public.results r left join public.site_pages page on page.id = r.page_id
    and (not p_published_only or page.visibility = 'public')
  where r.id = p_result_id and (not p_published_only or r.status = 'published');
$$;

-- Resolve only one publicly visible season avatar, ordered by tournament
-- creation time rather than the time of an individual knockout match.
create function public.get_public_character_tournament_avatar(p_character_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select avatar.path
  from public.tournament_entries e
  join public.tournaments t on t.id = e.tournament_id
  join public.candidates root on root.id = e.root_candidate_id
  join public.contests poll on poll.id = root.contest_id
  cross join lateral (select buttervote_private.public_root_avatar_path(root, poll) path) avatar
  where e.character_id = p_character_id and t.status not in ('draft', 'archived')
    and avatar.path is not null
  order by t.created_at desc, t.id desc
  limit 1;
$$;
revoke all on function public.get_public_character_tournament_avatar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_public_character_tournament_avatar(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
