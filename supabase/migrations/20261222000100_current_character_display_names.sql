-- Resolve current names at read time without modifying historical names or results.
create or replace function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean, p_max_rank integer)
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
        'work_names', buttervote_private.character_display_work_names(c.metadata),
        'tournament_entry_id', p.tournament_entry_id, 'rank_from', p.rank_from, 'rank_to', p.rank_to, 'finish_stage', p.finish_stage, 'display_name', p.display_name,
        'name', coalesce(c.name_zh, p.display_name, root.name, '参赛者')
      ) order by p.rank_from, p.rank_to, coalesce(p.display_name, c.name_zh, root.name), p.id), '[]')
      from public.result_placements p
      left join public.tournament_entries e on e.id = p.tournament_entry_id
      left join public.characters c on c.id = coalesce(e.character_id, p.character_id)
      left join public.candidates root on root.id = e.root_candidate_id
      left join public.contests poll on poll.id = root.contest_id
      where p.result_id = r.id and (p_max_rank is null or p.rank_from <= p_max_rank)
    )
  )
  from public.results r left join public.site_pages page on page.id = r.page_id
    and (not p_published_only or page.visibility = 'public')
  where r.id = p_result_id and (not p_published_only or r.status = 'published');
$$;

-- Include the current character name in both the export snapshot and its cache revision.
create or replace function public.get_bracket_image_export_state(
  p_group_id uuid,
  p_tournament_id uuid default null,
  p_include_snapshot boolean default false,
  p_expected_revision text default null
)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with recursive
  target_group as materialized (
    select * from public.contest_groups where id = p_group_id
  ),
  target as materialized (
    select tournament.* from public.tournaments as tournament
    where tournament.status <> 'archived' and exists (
      select 1 from public.tournament_matches as match
      join public.contests as contest on contest.id = match.contest_id
      where match.tournament_id = tournament.id and contest.group_id = p_group_id
        and contest.archived_at is null
    ) and exists (select 1 from target_group)
    order by (tournament.id = p_tournament_id) desc nulls last, tournament.updated_at desc, tournament.id
    limit 1
  ),
  matches as materialized (
    select match.* from public.tournament_matches as match
    where match.tournament_id = (select id from target) and match.contest_id is not null
      and match.round in ('round_of_16', 'quarterfinal', 'semifinal', 'final', 'third_place')
  ),
  export_contests as materialized (
    select contest.* from public.contests as contest
    where contest.id in (select contest_id from matches) and contest.group_id = p_group_id
      and contest.status <> 'draft' and contest.archived_at is null
  ),
  active_matches as materialized (
    select * from matches where contest_id in (select id from export_contests)
  ),
  entries as materialized (
    select entry.*, character.name_zh as character_name
    from public.tournament_entries as entry
    left join public.characters as character on character.id = entry.character_id
    where entry.id in (
      select unnest(array[left_entry_id, right_entry_id, winner_entry_id, loser_entry_id]) from active_matches
    )
  ),
  seed_ids as (
    select unnest(array[root_candidate_id, current_candidate_id, source_candidate_id]) as id from entries
    union select candidate.id from public.candidates as candidate
      where candidate.contest_id in (select id from export_contests) and candidate.is_active
  ),
  lineage as (
    select candidate.* from public.candidates as candidate
      where candidate.id in (select id from seed_ids) and candidate.is_active
    union
    select source.* from public.candidates as source
      join lineage on source.id = lineage.inherited_from_candidate_id where source.is_active
  ),
  requested_ids as materialized (
    select contest_id as id from matches union select contest_id from lineage
  ),
  relevant_contests as materialized (
    select * from public.contests where id in (select id from requested_ids)
  ),
  visibility as materialized (
    select * from public.get_contest_result_visibility(array(select id from requested_ids), false)
  ),
  result_versions as materialized (
    select * from public.public_result_cache_versions where contest_id in (select id from requested_ids)
  ),
  image_paths as materialized (
    select distinct image_path as path from lineage where image_path is not null and image_path <> ''
  ),
  assets as materialized (
    select image_paths.path,
      case when object.id is null then null else
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(
          object.id, object.version, object.updated_at, object.metadata
        )::text, 'UTF8')), 'hex') end as revision
    from image_paths left join storage.objects as object
      on object.bucket_id = 'vote-images' and object.name = image_paths.path
  ),
  material as (
    select jsonb_build_object(
      'protocol', 1, 'tournament', (select to_jsonb(target) from target),
      'group', (select to_jsonb(target_group) from target_group),
      'matches', (select coalesce(jsonb_agg(to_jsonb(matches) order by id), '[]') from matches),
      'contests', (select coalesce(jsonb_agg(to_jsonb(relevant_contests) order by id), '[]') from relevant_contests),
      'entries', (select coalesce(jsonb_agg(to_jsonb(entries) order by id), '[]') from entries),
      'candidates', (select coalesce(jsonb_agg(to_jsonb(lineage) order by id), '[]') from lineage),
      'visibility', (select coalesce(jsonb_agg(to_jsonb(visibility) order by contest_id), '[]') from visibility),
      'results', (select coalesce(jsonb_agg(to_jsonb(result_versions) order by contest_id), '[]') from result_versions),
      'assets', (select coalesce(jsonb_agg(to_jsonb(assets) order by path), '[]') from assets)
    ) as value
  ),
  state as (
    select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(material.value::text, 'UTF8')), 'hex') as revision,
      exists (select 1 from active_matches)
      and not exists (select 1 from relevant_contests where status <> 'published' or archived_at is not null)
      and not exists (select 1 from visibility where not full_results_visible or not show_weighted_love_score)
      and (select count(*) from visibility) = (select count(*) from requested_ids)
      and (select count(*) from result_versions) = (select count(*) from requested_ids)
      as results_cacheable
    from material
  )
  select jsonb_build_object(
    'groupId', p_group_id, 'groupName', (select name from target_group),
    'tournamentId', target.id, 'revision', state.revision, 'resultsCacheable', state.results_cacheable,
    'cacheable', state.results_cacheable and not exists (select 1 from assets where revision is null),
    'visibilityVersion', (floor(extract(epoch from greatest(target.updated_at,
      (select max(updated_at) from active_matches), (select max(visibility_version) from visibility))) * 1000)::bigint)::text,
    'assets', (select coalesce(jsonb_object_agg(path, revision), '{}') from assets),
    'snapshot', case when p_include_snapshot and (p_expected_revision is null or state.revision = p_expected_revision)
      then jsonb_build_object(
        'tournament', to_jsonb(target), 'loveVoteWeight', (select love_vote_weight from target_group),
        'matches', (select coalesce(jsonb_agg(to_jsonb(matches) order by id), '[]') from matches),
        'contests', (select coalesce(jsonb_agg(to_jsonb(export_contests) order by id), '[]') from export_contests),
        'entries', (select coalesce(jsonb_agg(to_jsonb(entries) order by id), '[]') from entries),
        'candidates', (select coalesce(jsonb_agg(to_jsonb(lineage) order by id), '[]') from lineage),
        'visibility', (select coalesce(jsonb_agg(to_jsonb(visibility) order by contest_id), '[]') from visibility),
        'tallies', (select coalesce(jsonb_agg(to_jsonb(tally) order by contest_id, candidate_id), '[]')
          from public.get_visible_contest_tallies(array(
            select export_contests.id from export_contests join visibility on visibility.contest_id = export_contests.id
            where visibility.full_results_visible
          ), false) as tally)
      ) else null end
  ) from target cross join state;
$$;
revoke all on function public.get_bracket_image_export_state(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.get_bracket_image_export_state(uuid, uuid, boolean, text) to service_role;
notify pgrst, 'reload schema';
