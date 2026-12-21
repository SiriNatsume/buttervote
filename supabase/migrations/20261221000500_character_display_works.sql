-- Legacy characters remain untouched until the dedicated data cleanup.
-- Read-time fallback is the first two associated works.
create function buttervote_private.has_display_work_config(p_metadata jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_metadata ? 'custom_display_works', false) or exists (
    select 1 from jsonb_array_elements(p_metadata->'works') as work
    where work ? 'display_order'
  );
$$;

create function buttervote_private.character_display_work_names(p_metadata jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select case when buttervote_private.has_display_work_config(p_metadata) then array(
    select work->>'name' from (
      select work from jsonb_array_elements(p_metadata->'works') work
      union all
      select work from jsonb_array_elements(coalesce(p_metadata->'custom_display_works', '[]'::jsonb)) work
    ) selected where work->>'display_order' in ('1', '2')
    order by work->>'display_order'
  ) else (buttervote_private.character_work_names(p_metadata))[1:2] end;
$$;

create function buttervote_private.valid_display_work_config(p_metadata jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  selected jsonb[];
  orders integer[];
  names text[];
begin
  if not buttervote_private.has_display_work_config(p_metadata) then return true; end if;
  if jsonb_typeof(coalesce(p_metadata->'custom_display_works', '[]'::jsonb)) <> 'array' then return false; end if;
  if exists (
    select 1 from jsonb_array_elements(p_metadata->'works') work
    where work ? 'display_order' and work->'display_order' not in ('null'::jsonb, '1'::jsonb, '2'::jsonb)
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_metadata->'custom_display_works', '[]'::jsonb)) work
    where jsonb_typeof(work) <> 'object' or jsonb_typeof(work->'name') is distinct from 'string'
      or nullif(btrim(work->>'name'), '') is null or char_length(work->>'name') > 300
      or coalesce(work->'display_order' not in ('1'::jsonb, '2'::jsonb), true)
  ) then return false; end if;
  select array_agg(work order by work->>'display_order') into selected
  from (
    select work from jsonb_array_elements(p_metadata->'works') work
    union all
    select work from jsonb_array_elements(coalesce(p_metadata->'custom_display_works', '[]'::jsonb)) work
  ) all_works where work->'display_order' in ('1'::jsonb, '2'::jsonb);
  select array_agg((work->>'display_order')::integer order by position),
    array_agg(btrim(work->>'name') order by position)
  into orders, names from unnest(selected) with ordinality as item(work, position);
  return coalesce(orders in (array[1], array[1,2])
    and cardinality(names) = (select count(distinct name) from unnest(names) name), false);
end;
$$;

alter table public.characters add constraint characters_display_work_config_check
  check (buttervote_private.valid_display_work_config(metadata));

create function buttervote_private.character_search_work_names(p_metadata jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select buttervote_private.character_work_names(p_metadata) || array(
    select work->>'name' from jsonb_array_elements(coalesce(p_metadata->'custom_display_works', '[]'::jsonb)) work
  );
$$;

drop index public.characters_work_search_idx;
create or replace function buttervote_private.character_work_search_text(p_metadata jsonb)
returns text language sql immutable set search_path = '' as $$
  select array_to_string(buttervote_private.character_search_work_names(p_metadata), '|');
$$;

do $$
declare
  extension_schema text;
begin
  select n.nspname into strict extension_schema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  execute format(
    'create index characters_work_search_idx on public.characters using gin (buttervote_private.character_work_search_text(metadata) %I.gin_trgm_ops)',
    extension_schema
  );
end;
$$;


create or replace function public.search_characters(p_search_text text, p_page integer default 1)
returns jsonb language sql stable security definer set search_path = '' as $$
  with terms as (
    select btrim(coalesce(p_search_text, '')) as term
  ), patterns as (
    select term, buttervote_private.escape_character_search_term(term) as pattern
    from terms
  ), matches as not materialized (
    select c.id
    from public.characters c
    cross join patterns p
    where char_length(p.term) <= 100
      and (p.term = '' or (
        c.search_text ilike '%' || p.pattern || '%'
        and buttervote_private.character_search_rank(
          array[c.name_zh, c.name_original] || c.name_variants, p.term, p.pattern) is not null
      ) or (
        buttervote_private.character_work_search_text(c.metadata) ilike '%' || p.pattern || '%'
        and buttervote_private.character_search_rank(
          buttervote_private.character_search_work_names(c.metadata), p.term, p.pattern) is not null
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
        'work_names', buttervote_private.character_display_work_names(c.metadata)) order by c.id)
      from page_ids join public.characters c using (id)
    ), '[]'::jsonb)
  )
  from bounds;
$$;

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

create or replace view buttervote_private.hall_of_fame_result_summary as
select r.id as result_id, r.title as result_title, r.status, r.revision,
  exists (select 1 from storage.objects o
    where o.bucket_id = 'result-images' and o.name = r.image_path) as has_image,
  first_place.occupants as first_place_count,
  coalesce(first_place.shared, false) as shared_first,
  c.id as character_id,
  coalesce(c.name_zh, p.display_name, root.name) as winner_name,
  coalesce(buttervote_private.character_display_work_names(c.metadata), array[]::text[]) as work_names,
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


create or replace function public.get_public_hall_of_fame(p_entry_id uuid default null)
returns table (
  id uuid, result_id uuid, event_title text, character_id uuid,
  winner_name text, work_name text, poster_path text, thumbnail_path text,
  result_revision integer, result_has_image boolean, page_slug text, homepage_group_id uuid,
  name_original text, work_names text[], champion_commentary text, historical_journey jsonb,
  tournament_id uuid, tournament_entry_id uuid
)
language sql stable security definer set search_path = '' as $$
  select h.id, s.result_id, coalesce(h.title_override, s.result_title),
    s.character_id, s.winner_name, array_to_string(s.work_names, E'\u3001'), a.poster_path, a.thumbnail_path,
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
    and ((a.poster_path is null
      and btrim(h.champion_commentary) = '' and (r.tournament_id is not null or h.historical_journey = '[]'::jsonb))
      or h.reviewed_character_id = s.character_id)
  order by h.sort_order, h.created_at, h.id;
$$;

create or replace function buttervote_private.admit_candidate(
  p_candidate public.candidates, p_selected uuid, p_proposal jsonb, p_avatar_path text
)
returns uuid language plpgsql set search_path = '' as $$
declare
  event_id uuid := buttervote_private.formal_tournament(p_candidate.contest_id);
  poll public.contests;
  character uuid := p_selected;
  matched uuid[];
  refs jsonb := coalesce(p_proposal->'refs', '[]');
  metadata jsonb;
  entry_id uuid;
  existing_entry uuid;
begin
  select * into poll from public.contests where id = p_candidate.contest_id;
  if not found or poll.archived_at is not null then raise exception '活动不存在或已归档。'; end if;
  if poll.candidate_description_max_length > 0
    and char_length(coalesce(p_candidate.description, '')) > poll.candidate_description_max_length then
    raise exception '候选项简介超过该活动的长度限制。';
  end if;

  if event_id is not null then
    select array_agg(distinct current_ref.character_id) into matched
    from public.character_external_refs current_ref
    join jsonb_to_recordset(refs) as ref(provider text, external_id text)
      on ref.provider = current_ref.provider and ref.external_id = current_ref.external_id;
    if cardinality(matched) > 1 or (character is not null and matched[1] <> character) then
      raise exception '外部条目指向不同的本站角色，请核实后重试。';
    end if;
    character := coalesce(character, matched[1]);
  elsif poll.require_linked_character and not buttervote_private.has_character_sources(character) then
    raise exception '请选择已有外部来源的本站角色。';
  end if;
  if p_candidate.image_path is null and character is not null then
    select avatar_path into p_candidate.image_path from public.characters where id = character;
  end if;

  if event_id is not null then
    if not exists (select 1 from public.tournament_stages where tournament_id = event_id
      and contest_id = poll.id and kind = 'screening') then
      raise exception '正式赛事的后续阶段由赛制工具生成候选项。';
    end if;
    if poll.status in ('voting', 'closed', 'published') then
      raise exception '海选已开赛，无法加入新的正式参赛者。';
    end if;
    if poll.nomination_image_required and p_candidate.image_path is null then
      raise exception '该海选要求候选项图片，请先上传图片。';
    end if;
    if character is null then
      metadata := jsonb_strip_nulls(jsonb_build_object('works', coalesce(p_proposal->'works', '[]'::jsonb),
        'custom_display_works', p_proposal->'custom_display_works',
        'voice_actors', coalesce(p_proposal->'voice_actors', '[]'::jsonb), 'description', p_candidate.description));
      if not buttervote_private.valid_character_metadata(metadata) then
        raise exception '新角色需要至少一个已确认的所属作品。';
      end if;
      -- Old pending nominations can still be admitted after deployment.
      if not buttervote_private.has_display_work_config(metadata) then
        metadata := metadata || jsonb_build_object(
          'works', (select jsonb_agg(work || jsonb_build_object(
            'display_order', case when position <= 2 then position else null end
          ) order by position) from jsonb_array_elements(metadata->'works')
            with ordinality as item(work, position)),
          'custom_display_works', '[]'::jsonb
        );
      end if;
      if not buttervote_private.valid_display_work_config(metadata) then
        raise exception '请选择 1–2 个不同的主显示作品，并设置有效顺序。';
      end if;
      character := p_candidate.id;
      insert into public.characters(id, name_zh, name_original, name_variants, avatar_path, metadata)
      values (character, coalesce(nullif(p_proposal->>'name_zh', ''), p_candidate.name),
        nullif(p_proposal->>'name_original', ''),
        array(select jsonb_array_elements_text(coalesce(p_proposal->'name_variants', '[]'::jsonb))),
        p_avatar_path, metadata);
    end if;
    perform 1 from public.characters where id = character for update;
    select id into existing_entry from public.tournament_entries where tournament_id = event_id
      and character_id = character;
    if existing_entry is not null then
      raise exception using message = format('该角色已在本届赛事录取（%s）。', p_candidate.name),
        detail = existing_entry::text;
    end if;
    insert into public.character_external_refs(character_id, provider, external_id)
    select distinct character, ref.provider, ref.external_id
    from jsonb_to_recordset(refs) as ref(provider text, external_id text)
    where not exists (select 1 from public.character_external_refs r
      where r.character_id = character and r.provider = ref.provider and r.external_id = ref.external_id)
    order by 2, 3;
  end if;

  insert into public.candidates (id, contest_id, nomination_id, name, description, nominator_display_name,
    nominator_note, image_path, image_width, image_height, image_size, inherited_from_candidate_id, direct_character_id)
  values (p_candidate.id, poll.id, p_candidate.nomination_id, p_candidate.name, p_candidate.description,
    p_candidate.nominator_display_name, p_candidate.nominator_note, p_candidate.image_path,
    p_candidate.image_width, p_candidate.image_height, p_candidate.image_size, p_candidate.inherited_from_candidate_id,
    case when event_id is null then character end);

  if event_id is not null then
    insert into public.tournament_entries(tournament_id, root_candidate_id, current_candidate_id, source_candidate_id, character_id)
    values (event_id, p_candidate.id, p_candidate.id, p_candidate.id, character) returning id into entry_id;
    update public.candidates set tournament_entry_id = entry_id where id = p_candidate.id;
  end if;
  return p_candidate.id;
end;
$$;

revoke all on function buttervote_private.has_display_work_config(jsonb),
  buttervote_private.character_display_work_names(jsonb),
  buttervote_private.valid_display_work_config(jsonb),
  buttervote_private.character_search_work_names(jsonb) from public, anon, authenticated;
grant execute on function buttervote_private.has_display_work_config(jsonb),
  buttervote_private.character_display_work_names(jsonb),
  buttervote_private.valid_display_work_config(jsonb),
  buttervote_private.character_search_work_names(jsonb) to service_role;
notify pgrst, 'reload schema';
