create function buttervote_private.valid_result_display_groups(groups jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  item jsonb;
  first_rank numeric;
  last_rank numeric;
begin
  if jsonb_typeof(groups) is distinct from 'array' then
    return false;
  end if;
  for item in select value from jsonb_array_elements(groups)
  loop
    if jsonb_typeof(item) is distinct from 'object'
      or jsonb_typeof(item->'label') is distinct from 'string'
      or char_length(btrim(item->>'label')) not between 1 and 80
      or jsonb_typeof(item->'from') is distinct from 'number'
      or not (item ? 'to')
      or jsonb_typeof(item->'to') not in ('number', 'null') then
      return false;
    end if;
    first_rank := (item->>'from')::numeric;
    last_rank := (item->>'to')::numeric;
    if first_rank < 1 or first_rank > 2147483647 or first_rank <> trunc(first_rank)
      or last_rank < first_rank or last_rank > 2147483647 or last_rank <> trunc(last_rank) then
      return false;
    end if;
  end loop;
  return not exists (
    select from jsonb_array_elements(groups) with ordinality a(item, position)
    join jsonb_array_elements(groups) with ordinality b(item, position) on a.position < b.position
    where (a.item->>'from')::numeric <= coalesce((b.item->>'to')::numeric, 2147483647)
      and (b.item->>'from')::numeric <= coalesce((a.item->>'to')::numeric, 2147483647)
  );
end;
$$;

alter table public.results add column display_groups jsonb not null default '[]'::jsonb
  check (buttervote_private.valid_result_display_groups(display_groups));
alter table public.contest_group_homepage_settings add column show_final_result boolean not null default false;
revoke all on function buttervote_private.valid_result_display_groups(jsonb) from public, anon, authenticated;
grant execute on function buttervote_private.valid_result_display_groups(jsonb) to service_role;

-- Existing callers can keep saving placements with the six-argument RPC. The
-- editor can save the display configuration and all other changes atomically.
create function public.save_result(
  p_result_id uuid, p_revision integer, p_title text, p_event_date date, p_page_id uuid,
  p_placements jsonb, p_display_groups jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  new_revision integer;
begin
  if not buttervote_private.valid_result_display_groups(p_display_groups) then
    raise exception '分组名次区间无效或重叠。';
  end if;
  new_revision := public.save_result(p_result_id, p_revision, p_title, p_event_date, p_page_id, p_placements);
  update public.results set display_groups = p_display_groups where id = p_result_id;
  return new_revision;
end;
$$;
revoke all on function public.save_result(uuid, integer, text, date, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_result(uuid, integer, text, date, uuid, jsonb, jsonb) to service_role;

create or replace function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'title', r.title, 'event_date', r.event_date, 'status', r.status,
    'published_at', r.published_at, 'tournament_id', r.tournament_id, 'revision', r.revision,
    'has_image', r.image_path is not null, 'display_groups', r.display_groups,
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

notify pgrst, 'reload schema';
