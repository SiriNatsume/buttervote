create function public.list_character_directory_page(p_name text, p_work text, p_page integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with terms as (
    select btrim(coalesce(p_name, '')) as name, btrim(coalesce(p_work, '')) as work
  ), patterns as (
    select name, work, buttervote_private.escape_character_search_term(name) as name_pattern,
      buttervote_private.escape_character_search_term(work) as work_pattern
    from terms
  ), matches as not materialized (
    select c.id
    from public.characters c
    cross join patterns p
    where char_length(p.name) <= 100 and char_length(p.work) <= 100
      and (p.name = '' or (
        c.search_text ilike '%' || p.name_pattern || '%'
        and buttervote_private.character_search_rank(
          array[c.name_zh, c.name_original] || c.name_variants, p.name, p.name_pattern) is not null
      ))
      and (p.work = '' or (
        buttervote_private.character_work_search_text(c.metadata) ilike '%' || p.work_pattern || '%'
        and buttervote_private.character_search_rank(
          buttervote_private.character_work_names(c.metadata), p.work, p.work_pattern) is not null
      ))
  ), totals as (
    select count(*) as total, greatest(1, (count(*) + 19) / 20) as pages from matches
  ), bounds as (
    select total, pages, least(pages, greatest(coalesce(p_page, 1), 1)) as page from totals
  ), page_ids as (
    select id from matches order by id
    offset ((select page from bounds) - 1) * 20 limit 20
  )
  select jsonb_build_object(
    'page', bounds.page, 'totalCount', bounds.total, 'totalPages', bounds.pages,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name_zh', c.name_zh,
        'name_original', c.name_original, 'avatar_path', c.avatar_path,
        'work_names', buttervote_private.character_work_names(c.metadata)) order by c.id)
      from page_ids join public.characters c using (id)
    ), '[]'::jsonb)
  )
  from bounds;
$$;

revoke all on function public.list_character_directory_page(text, text, integer) from public, anon, authenticated;
grant execute on function public.list_character_directory_page(text, text, integer) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
