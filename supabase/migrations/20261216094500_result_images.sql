alter table public.results add column image_path text;
grant update (image_path, revision) on public.results to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('result-images', 'result-images', false, 1048576, array['image/jpeg']);

create or replace function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'title', r.title, 'event_date', r.event_date, 'status', r.status,
    'published_at', r.published_at, 'tournament_id', r.tournament_id, 'revision', r.revision,
    'has_image', r.image_path is not null,
    'rule_version', r.rule_version, 'page', case when page.id is not null then jsonb_build_object(
      'id', page.id, 'title', page.title, 'slug', page.slug, 'visibility', page.visibility
    ) end,
    'placements', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'character_id', c.id, 'character_name', c.name_zh,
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

notify pgrst, 'reload schema';
