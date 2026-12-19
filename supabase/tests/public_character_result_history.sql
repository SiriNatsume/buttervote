begin;

do $$
declare
  character_a uuid := gen_random_uuid();
  character_b uuid := gen_random_uuid();
  character_c uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  group_id uuid := gen_random_uuid();
  root_contest uuid := gen_random_uuid();
  match_contest uuid := gen_random_uuid();
  calling_contest uuid := gen_random_uuid();
  independent_contest uuid := gen_random_uuid();
  root_candidate uuid := gen_random_uuid();
  match_candidate uuid := gen_random_uuid();
  entry_id uuid := gen_random_uuid();
  stage_id uuid := gen_random_uuid();
  page_id uuid := gen_random_uuid();
  station_board uuid := gen_random_uuid();
  historic_board uuid := gen_random_uuid();
  draft_board uuid := gen_random_uuid();
begin
  insert into public.characters(id, name_zh, metadata) values
    (character_a, 'Original character name', '{"works":[{"name":"Fixture"}],"voice_actors":[]}'),
    (character_b, 'Corrected character', '{"works":[{"name":"Fixture"}],"voice_actors":[]}'),
    (character_c, 'Another finalist', '{"works":[{"name":"Fixture"}],"voice_actors":[]}');
  insert into public.tournaments(id, name, status) values (event_id, 'History event', 'completed');
  insert into public.contest_groups(id, name) values (group_id, 'Bracket location');
  insert into public.contests(id, title, status, group_id, closed_result_visibility) values
    (root_contest, 'Screening', 'published', group_id, 'public'),
    (match_contest, 'Tournament match', 'published', group_id, 'public'),
    (calling_contest, 'Calling', 'closed', null, 'public'),
    (independent_contest, 'Independent match', 'closed', null, 'public');
  insert into public.tournament_stages(id, tournament_id, kind, contest_id, group_id, sequence) values
    (gen_random_uuid(), event_id, 'screening', root_contest, group_id, 1),
    (stage_id, event_id, 'knockout', match_contest, group_id, 2);
  insert into public.contest_group_homepage_settings(contest_group_id, show_bracket, featured_tournament_id)
    values (group_id, true, event_id);
  insert into public.candidates(id, contest_id, name) values (root_candidate, root_contest, 'Screening name');
  insert into public.tournament_entries(id, tournament_id, root_candidate_id, current_candidate_id, character_id)
    values (entry_id, event_id, root_candidate, root_candidate, character_a);
  insert into public.candidates(id, contest_id, name, inherited_from_candidate_id, tournament_entry_id)
    values (match_candidate, match_contest, 'Match name', root_candidate, entry_id);
  insert into public.candidates(contest_id, name, direct_character_id) values
    (independent_contest, 'Independent alias 1', character_a),
    (independent_contest, 'Independent alias 2', character_a),
    (calling_contest, 'Calling alias', character_a);
  insert into public.tournament_matches(tournament_id, stage_id, contest_id, round, slot, left_entry_id)
    values (event_id, stage_id, match_contest, 'final', 1, entry_id);
  insert into public.contest_calling_sessions(contest_id, status, seed)
    values (calling_contest, 'draft', 'fixture');

  insert into public.site_pages(id, title, slug, visibility)
    values (page_id, 'Historic location', 'history-' || page_id, 'public');
  insert into public.results(id, title, tournament_id, page_id, status, published_at) values
    (station_board, 'Station board', event_id, null, 'published', now()),
    (historic_board, 'Historic board', null, page_id, 'published', now()),
    (draft_board, 'Draft board', null, null, 'draft', null);
  insert into public.result_placements(result_id, tournament_entry_id, character_id, rank_from, rank_to)
  values (station_board, entry_id, null, 1, 1), (historic_board, null, character_a, 2, 3),
    (historic_board, null, character_b, 2, 3), (historic_board, null, character_c, 1, 1),
    (draft_board, null, character_a, 1, 1);

  execute 'set local role anon';
  if (select count(*) from public.get_public_character_placements(character_a)) <> 2
    or not exists (select 1 from public.get_public_character_placements(character_a)
      where result_id = historic_board and page_slug = 'history-' || page_id and rank_from = 2 and rank_to = 3)
    or not exists (select 1 from public.get_public_character_placements(character_a)
      where result_id = station_board and bracket_group_id = group_id and homepage_group_id = group_id) then
    raise exception 'Public placement history must combine both identities and expose only published destinations';
  end if;
  if (select count(*) from public.candidates c where c.direct_character_id = character_a
      and c.contest_id = independent_contest) <> 2
    or has_table_privilege('anon', 'public.tournament_entries', 'SELECT')
    or not exists (select 1 from public.candidates c
      where c.tournament_entry_id = entry_id and c.id = match_candidate)
    or not exists (select 1 from public.get_contest_result_visibility(array[calling_contest], false)
      where result_page_visible and calling_progress_visible and not full_results_visible)
    or exists (select 1 from public.get_visible_contest_tallies(array[calling_contest], false))
    or not exists (select 1 from public.get_contest_result_visibility(array[independent_contest], false)
      where full_results_visible and not show_weighted_love_score)
    or (select count(*) from public.get_visible_contest_tallies(array[independent_contest], false)
      where score = 0) <> 2 then
    raise exception 'The public vote history must track both identities without exposing calling scores';
  end if;
  execute 'reset role';

  -- Event dates take precedence over the considerably later publication dates
  -- of reconstructed historical results. Missing dates stay at the end.
  update public.results set event_date = '2025-01-01', published_at = '2026-12-01' where id = station_board;
  update public.results set event_date = '2025-06-01', published_at = '2026-11-01' where id = historic_board;
  if (select array_agg(h.result_id order by h.ordinality)
      from public.get_public_character_placements(character_a) with ordinality h)
     is distinct from array[historic_board, station_board] then
    raise exception 'Character placement history must sort by event date';
  end if;
  update public.results set event_date = null where id = historic_board;
  if (select array_agg(h.result_id order by h.ordinality)
      from public.get_public_character_placements(character_a) with ordinality h)
     is distinct from array[station_board, historic_board] then
    raise exception 'Undated historical results must follow dated events';
  end if;

  update public.characters set name_zh = 'Renamed original' where id = character_a;
  update public.site_pages set slug = 'moved-' || page_id where id = page_id;
  if not exists (select 1 from public.get_public_character_placements(character_a)
      where result_id = historic_board and page_slug = 'moved-' || page_id) then
    raise exception 'Renaming a character or moving a source page must preserve the history';
  end if;
  update public.site_pages set visibility = 'admin_only' where id = page_id;
  update public.contest_group_homepage_settings set show_bracket = false where contest_group_id = group_id;
  update public.contests set status = 'closed', closed_result_visibility = 'admin_only' where id = root_contest;
  execute 'set local role anon';
  if (select count(*) from public.get_public_character_placements(character_a)) <> 2
    or exists (select 1 from public.get_public_character_placements(character_a)
      where page_slug is not null or page_title is not null or bracket_group_id is not null)
    or exists (select 1 from public.candidates where id = match_candidate)
    or exists (select 1 from public.get_contest_result_visibility(array[match_contest], false) where result_page_visible) then
    raise exception 'Hidden source links and inherited polls must disappear while the published final standings remain';
  end if;
  execute 'reset role';

  update public.contest_group_homepage_settings set show_final_result = true where contest_group_id = group_id;
  execute 'set local role anon';
  if not exists (select from public.get_public_character_placements(character_a)
    where result_id = station_board and homepage_group_id = group_id and bracket_group_id is null)
    or public.get_published_result(station_board)->>'homepage_group_id' is distinct from group_id::text then
    raise exception 'An enabled final ranking must provide a homepage destination even when the bracket is hidden';
  end if;
  execute 'reset role';
  update public.contest_group_homepage_settings set show_final_result = false where contest_group_id = group_id;

  delete from public.site_pages where id = page_id;
  perform public.rebind_tournament_entry(event_id, entry_id, character_b);
  if not exists (select 1 from public.tournament_entries where id = entry_id and character_id = character_b) then
    raise exception 'Expected identity lookup to follow the rebind';
  end if;
  update public.contests set status = 'published' where id = root_contest;
  execute 'set local role anon';
  if (select count(*) from public.get_public_character_placements(character_a)) <> 1
    or not exists (select 1 from public.get_public_character_placements(character_b) where result_id = station_board)
    or not exists (select 1 from public.get_public_character_placements(character_a)
      where result_id = historic_board and page_slug is null)
    or not exists (select 1 from public.candidates c
      where c.tournament_entry_id = entry_id and c.id = match_candidate) then
    raise exception 'Entry rebind must move station history without changing the historical ranking';
  end if;
  execute 'reset role';
end;
$$;

rollback;
