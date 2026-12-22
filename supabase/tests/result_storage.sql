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
  update public.characters set name_zh = 'Renamed fixture character' where id = first_character;
  if not exists (
    select 1 from jsonb_array_elements(public.get_published_result(board_id)->'placements') placement
    where placement->>'id' = first_placement::text
      and placement->>'name' = 'Renamed fixture character'
      and placement->>'display_name' = 'Historic name'
      and placement->>'rank_from' = '1' and placement->>'rank_to' = '2'
  ) then raise exception 'The current Character name must override the stored historical name without changing the placement'; end if;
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

do $$
declare
  event jsonb := public.create_tournament_and_screening('Editable stage fixture', null, 4, false, null);
  character uuid := gen_random_uuid();
  candidate uuid := gen_random_uuid();
  entry uuid;
  board uuid;
  rank_row jsonb;
begin
  insert into public.characters(id, name_zh, metadata) values
    (character, 'Editable stage character', '{"works":[{"name":"Fixture"}],"voice_actors":[]}');
  perform public.admit_manual_candidate(jsonb_build_object('id', candidate,
    'contest_id', event->>'contestId', 'name', 'Editable stage character'), character, null);
  select tournament_entry_id into strict entry from public.candidates where id = candidate;
  insert into public.results(title, tournament_id, status, published_at)
    values ('Editable stage fixture', (event->>'tournamentId')::uuid, 'published', now()) returning id into board;
  insert into public.result_placements(result_id, tournament_entry_id, rank_from, rank_to, finish_stage, display_name)
    values (board, entry, 1, 1, '冠军赛', 'Old official display name');
  update public.characters set name_zh = 'Renamed official character' where id = character;
  if not exists (
    select 1 from jsonb_array_elements(public.get_published_result(board)->'placements') placement
    where placement->>'tournament_entry_id' = entry::text
      and placement->>'name' = 'Renamed official character'
      and placement->>'display_name' = 'Old official display name'
      and placement->>'rank_from' = '1' and placement->>'rank_to' = '1'
  ) or (select name from public.candidates where id = candidate) <> 'Editable stage character' then
    raise exception 'The official name should follow Character while preserving the candidate and placement';
  end if;
  rank_row := jsonb_build_object('tournament_entry_id', entry, 'rank_from', 1, 'rank_to', 1);
  perform public.save_result(board, 1, 'Editable stage fixture', null, null,
    jsonb_build_array(rank_row || '{"finish_stage":"  决赛  "}'));
  perform public.save_result(board, 2, 'Editable stage fixture', null, null, jsonb_build_array(rank_row));
  if not exists (select 1 from public.result_placements where result_id = board and tournament_entry_id = entry
    and finish_stage = '决赛') or public.get_published_result(board) is null then
    raise exception 'An edited finish stage should stay visible and survive a later ranks-only save';
  end if;
  perform public.save_result(board, 3, 'Editable stage fixture', null, null,
    jsonb_build_array(rank_row || '{"finish_stage":"  "}'));
  if not exists (select 1 from public.result_placements where result_id = board and tournament_entry_id = entry
    and finish_stage is null) then raise exception 'A submitted blank should clear the finish stage'; end if;
end;
$$;

do $$
declare
  board uuid := public.create_historical_result('Display group fixture');
  character uuid := gen_random_uuid();
  placements jsonb;
  groups jsonb := '[{"from":3,"to":null,"label":"Later"},{"from":1,"to":2,"label":"First"}]';
begin
  insert into public.characters(id, name_zh, metadata) values
    (character, 'Grouped fixture', '{"works":[{"name":"Fixture"}],"voice_actors":[]}');
  placements := jsonb_build_array(jsonb_build_object('character_id', character, 'rank_from', 1, 'rank_to', 1));
  perform public.save_result(board, 1, 'Display group fixture', null, null, placements, groups);
  if public.get_result_admin(board)->'placements'->0->'work_names' is distinct from '["Fixture"]'::jsonb then
    raise exception 'Rankings should return the character work names';
  end if;
  perform public.save_result(board, 2, 'Display group fixture', null, null, placements);
  if (public.get_result_admin(board)->'display_groups') is distinct from groups then
    raise exception 'A legacy save lost display groups';
  end if;
  begin
    perform public.save_result(board, 3, 'Invalid display group fixture', null, null, placements,
      '[{"from":1,"to":null,"label":"Overlap"},{"from":2,"to":3,"label":"A"}]');
    raise exception 'Expected overlapping groups to be rejected';
  exception when raise_exception then
    if sqlerrm <> '分组名次区间无效或重叠。' then raise; end if;
  end;
  perform public.set_result_publication(board, 3, true);
  if (public.get_published_result(board)->'display_groups') is distinct from groups
    or (public.get_published_result(board)->>'title') is distinct from 'Display group fixture'
    or has_function_privilege('anon', 'public.save_result(uuid, integer, text, date, uuid, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'Unexpected group configuration or permissions';
  end if;
  perform public.save_result(board, 4, 'Display group fixture', null, null, placements, '[]');
  if public.get_published_result(board)->'display_groups' is distinct from '[]'::jsonb then
    raise exception 'Clearing the configuration must restore the ungrouped result';
  end if;
  perform public.set_result_publication(board, 5, false);
  if public.get_published_result(board) is not null then raise exception 'Withdrawn groups remain visible'; end if;
end;
$$;

rollback;
