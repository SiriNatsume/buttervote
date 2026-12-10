begin;

do $$
declare
  first_character uuid := gen_random_uuid();
  second_character uuid := gen_random_uuid();
  page_id uuid := gen_random_uuid();
  board_id uuid;
  first_placement uuid;
  ranks jsonb;
  revised jsonb;
begin
  insert into public.characters(id, name_zh, metadata) values
    (first_character, 'First fixture character', '{"works":[{"name":"Fixture"}],"voice_actors":[]}'),
    (second_character, 'Second fixture character', '{"works":[{"name":"Fixture"}],"voice_actors":[]}');
  insert into public.site_pages(id, title, slug, visibility)
    values (page_id, 'Historical fixture', 'historical-fixture-' || page_id, 'admin_only');
  board_id := public.create_historical_result('Historical final standings');
  ranks := jsonb_build_array(
    jsonb_build_object('character_id', first_character, 'rank_from', 1, 'rank_to', 2, 'display_name', 'Historic name'),
    jsonb_build_object('character_id', second_character, 'rank_from', 1, 'rank_to', 3)
  );
  perform public.save_result(board_id, 1, 'Historical final standings', '2022-06-12', page_id, ranks);
  if public.get_published_result(board_id) is not null then raise exception 'Draft is public'; end if;
  begin
    perform public.set_result_publication(board_id, 2, true);
    raise exception 'Expected invalid tie to be rejected';
  exception when raise_exception then
    if sqlerrm not like '名次须从第 1 名连续排列%' then raise; end if;
  end;
  ranks := jsonb_set(ranks, '{1,rank_to}', '2');
  perform public.save_result(board_id, 2, 'Historical final standings', '2022-06-12', page_id, ranks);
  perform public.set_result_publication(board_id, 3, true);
  select id into strict first_placement from public.result_placements
  where result_id = board_id and character_id = first_character;
  if public.get_published_result(board_id)->>'page' is not null then
    raise exception 'A private source page was exposed';
  end if;
  update public.site_pages set visibility = 'public', slug = 'fixture-moved-' || page_id where id = page_id;
  if (public.get_published_result(board_id)->'page'->>'slug') is distinct from 'fixture-moved-' || page_id then
    raise exception 'The board did not follow the source page by ID';
  end if;

  revised := jsonb_set(jsonb_set(ranks, '{0,rank_to}', '1'), '{1,rank_from}', '2');
  begin
    perform public.save_result(board_id, 3, 'Stale edit', null, page_id, revised);
    raise exception 'Expected stale edit to be rejected';
  exception when raise_exception then
    if sqlerrm <> '榜单已被更新，请刷新后重试。' then raise; end if;
  end;
  perform public.save_result(board_id, 4, 'Corrected final standings', '2022-06-12', page_id, revised);
  if (public.get_published_result(board_id)->>'title') is distinct from 'Corrected final standings'
    or not exists (select 1 from public.result_placements where id = first_placement and rank_to = 1) then
    raise exception 'A published correction did not preserve visibility or placement identity';
  end if;
  delete from public.site_pages where id = page_id;
  if public.get_published_result(board_id) is null or public.get_published_result(board_id)->>'page' is not null then
    raise exception 'Deleting a page should remove its link only';
  end if;

  -- The projected RPC and the table policies both need to enforce the draft boundary.
  execute 'set local role anon';
  if not exists (select 1 from public.results where id = board_id)
    or (select count(*) from public.result_placements where result_id = board_id) <> 2
    or public.get_published_result(board_id) is null
    or has_column_privilege('anon', 'public.results', 'page_id', 'SELECT')
    or has_function_privilege('anon', 'public.get_result_admin(uuid)', 'EXECUTE') then
    raise exception 'Unexpected public Result permissions';
  end if;
  execute 'reset role';
  perform public.set_result_publication(board_id, 5, false);
  execute 'set local role anon';
  if exists (select 1 from public.results where id = board_id)
    or exists (select 1 from public.result_placements where result_id = board_id)
    or public.get_published_result(board_id) is not null then
    raise exception 'Withdrawing a result must hide both tables and the public projection';
  end if;
  execute 'reset role';
end;
$$;

rollback;
