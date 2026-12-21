-- Keep the selected result IDs private, like the navigation layout.
alter policy "Anyone can read site settings" on public.site_settings
  using (key not in ('site_navigation_layout', 'site_history_overview'));

-- Share the full result projection, with an optional rank boundary for summaries.
create function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean, p_max_rank integer)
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
        'tournament_entry_id', p.tournament_entry_id, 'rank_from', p.rank_from, 'rank_to', p.rank_to, 'finish_stage', p.finish_stage, 'display_name', p.display_name,
        'name', coalesce(p.display_name, c.name_zh, root.name, '参赛者')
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

revoke all on function buttervote_private.result_detail(uuid, boolean, integer)
  from public, anon, authenticated, service_role;

create or replace function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean)
returns jsonb language sql stable set search_path = '' as $$
  select buttervote_private.result_detail(p_result_id, p_published_only, null);
$$;

-- A missing configuration includes published results in reverse event-date order.
-- An explicitly empty selection is respected. Publication is checked every time.
create function public.get_published_tournament_history()
returns jsonb language sql stable security definer set search_path = '' as $$
  with configuration as (
    select case when jsonb_typeof(value->'resultIds') = 'array' then value->'resultIds' else '[]'::jsonb end as ids
    from public.site_settings where key = 'site_history_overview'
  ), selected as (
    select item.id, min(item.position) as position
    from configuration cross join lateral jsonb_array_elements_text(configuration.ids)
      with ordinality as item(id, position)
    group by item.id
  )
  select coalesce(jsonb_agg(buttervote_private.result_detail(r.id, true, 4)
    order by selected.position, r.event_date desc nulls last, r.created_at desc, r.id), '[]'::jsonb)
  from public.results r left join selected on selected.id = r.id::text
  where r.status = 'published' and (selected.id is not null or not exists (select 1 from configuration));
$$;

revoke all on function public.get_published_tournament_history() from public, anon, authenticated;
grant execute on function public.get_published_tournament_history() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
