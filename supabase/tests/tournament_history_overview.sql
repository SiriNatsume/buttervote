begin;

do $$
declare
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  draft_id uuid := gen_random_uuid();
  page_id uuid := gen_random_uuid();
  profile_id uuid;
  overview jsonb;
  full_result jsonb;
  result_ids text[];
begin
  insert into public.site_pages(id, title, slug, visibility)
    values (page_id, 'Overview fixture page', 'overview-' || page_id, 'public');
  insert into public.results(id, title, event_date, page_id, status, published_at, image_path) values
    (first_id, 'Overview first', '2024-01-01', page_id, 'published', now(), 'fixture.jpg'),
    (second_id, 'Overview second', '2025-01-01', null, 'published', now(), null),
    (draft_id, 'Private draft', '2026-01-01', null, 'draft', null, null);
  for i in 1..6 loop
    insert into public.characters(name_zh, metadata) values ('Overview fixture ' || i,
      '{"works":[{"name":"Fixture"}],"voice_actors":[]}') returning id into profile_id;
    insert into public.result_placements(result_id, character_id, rank_from, rank_to)
      values (first_id, profile_id, case when i between 3 and 5 then 3 else i end,
        case when i between 3 and 5 then 5 else i end);
    if i = 1 then
      insert into public.result_placements(result_id, character_id, rank_from, rank_to)
        values (second_id, profile_id, 1, 1), (draft_id, profile_id, 1, 1);
    end if;
  end loop;

  -- The transaction restores any existing site configuration after testing.
  delete from public.site_settings where key = 'site_history_overview';
  execute 'set local role anon';
  select array_agg(item->>'id' order by position) into result_ids
  from jsonb_array_elements(public.get_published_tournament_history()) with ordinality as entry(item, position)
  where item->>'id' in (first_id::text, second_id::text, draft_id::text);
  if result_ids is distinct from array[second_id::text, first_id::text] then
    raise exception 'The default overview must include published results in reverse event-date order';
  end if;
  execute 'reset role';

  insert into public.site_settings(key, value) values ('site_history_overview',
    jsonb_build_object('resultIds', jsonb_build_array(first_id, draft_id, second_id, gen_random_uuid())));
  execute 'set local role anon';
  overview := public.get_published_tournament_history();
  full_result := public.get_published_result(first_id);
  if jsonb_array_length(overview) <> 2 or overview->0->>'id' is distinct from first_id::text
    or overview->1->>'id' is distinct from second_id::text
    or jsonb_array_length(overview->0->'placements') <> 5
    or jsonb_array_length(full_result->'placements') <> 6
    or overview->0->'page'->>'slug' is distinct from 'overview-' || page_id
    or overview->0->>'has_image' <> 'true'
    or exists (select 1 from public.site_settings where key = 'site_history_overview') then
    raise exception 'Overview must respect selection/order, preserve ties and share the public result projection without exposing settings';
  end if;
  execute 'reset role';

  update public.results set status = 'draft' where id = first_id;
  update public.site_pages set visibility = 'admin_only' where id = page_id;
  execute 'set local role anon';
  overview := public.get_published_tournament_history();
  if jsonb_array_length(overview) <> 1 or overview->0->>'id' is distinct from second_id::text then
    raise exception 'Unpublishing a selected result must hide it';
  end if;
  execute 'reset role';

  update public.results set status = 'published' where id = first_id;
  execute 'set local role anon';
  overview := public.get_published_tournament_history();
  if overview->0->>'id' is distinct from first_id::text or overview->0->'page' is distinct from 'null'::jsonb then
    raise exception 'Republishing restores the selected result but a private destination must stay hidden';
  end if;
  execute 'reset role';

  update public.site_settings set value = '{"resultIds":[]}' where key = 'site_history_overview';
  execute 'set local role anon';
  if public.get_published_tournament_history() <> '[]'::jsonb then
    raise exception 'An explicitly empty selection must remain empty';
  end if;
  execute 'reset role';
end;
$$;

rollback;
