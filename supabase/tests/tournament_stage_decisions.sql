begin;

create function pg_temp.tournament_tally(p_contest_id uuid, p_scores jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'contestId', p_contest_id, 'revision', source->'revision',
    'voteType', source->'contest'->'vote_type', 'loveVoteWeight', source->'loveVoteWeight',
    'loveVoteScoreMode', 'weighted', 'scores', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'candidateId', c->'id', 'score', coalesce(p_scores->(c->>'id'), '0')
      )), '[]')
      from jsonb_array_elements(source->'candidates') c
    )
  )
  from (select public.get_tournament_tally_source(p_contest_id) source) tally;
$$;

do $$
declare
  event_id uuid;
  group_id uuid := gen_random_uuid();
  screening_id uuid;
  screening_stage_id uuid;
  roots uuid[];
  screening_loser uuid;
  inactive_entry uuid;
  first_entry uuid;
  first_preliminary uuid;
  preliminary_loser uuid;
  old_current uuid;
  tally jsonb;
  groups jsonb;
  payload jsonb;
  result jsonb;
  log_id uuid;
  screening_log_id uuid;
  decisions jsonb;
  poll_ids uuid[];
  preliminary_ids uuid[];
  first_tie_ids uuid[];
  prelim_entries jsonb;
  next_matches jsonb;
  source_results jsonb;
  source_round text;
  target_round text;
  champion uuid;
  board_id uuid;
  ranking_inputs jsonb;
  placements jsonb;
  hidden_tiebreaker uuid;
  corrected_ranks jsonb;
begin
  insert into public.contest_groups(id, name, love_vote_weight) values (group_id, 'Decision fixture', 3);
  result := public.create_tournament_and_screening('Decision fixture', group_id, 4, false, null);
  event_id := (result->>'tournamentId')::uuid;
  screening_id := (result->>'contestId')::uuid;
  select s.id into strict screening_stage_id from public.tournament_stages s where s.contest_id = screening_id;
  select array_agg(gen_random_uuid()) into roots from generate_series(1, 19);
  -- Exercise admission-time Entries and one legacy Candidate awaiting repair.
  perform public.admit_manual_candidate(
    jsonb_build_object('id', roots[1], 'contest_id', screening_id, 'name', 'Member 1'),
    null, '{"works":[{"name":"Work 1"}]}'
  );
  perform public.admit_manual_candidate(
    jsonb_build_object('id', roots[19], 'contest_id', screening_id, 'name', 'Inactive member'),
    null, '{"works":[{"name":"Work 2"}]}'
  );
  insert into public.candidates(id, contest_id, name)
  select roots[n], screening_id, 'Member ' || n from generate_series(2, 18) n;
  insert into public.tournament_entries(tournament_id, root_candidate_id, source_candidate_id, current_candidate_id)
  select event_id, roots[n], roots[n], roots[n] from generate_series(2, 17) n;
  select tournament_entry_id into strict first_entry from public.candidates where id = roots[1];
  select tournament_entry_id into strict inactive_entry from public.candidates where id = roots[19];
  update public.candidates set is_active = false where id = roots[19];
  update public.contests set status = 'closed' where id = screening_id;

  select jsonb_agg(jsonb_build_object('group', chr(64 + g), 'candidates', (
    select jsonb_agg(jsonb_build_object('candidateId', roots[n], 'screeningRank', n))
    from generate_series(case when g = 1 then 1 else 4 * (g - 1) + 2 end, 4 * g + 1) n
  ))) into groups from generate_series(1, 4) g;
  payload := jsonb_build_object('screeningStageId', screening_stage_id, 'groups', groups);

  tally := jsonb_build_array(pg_temp.tournament_tally(screening_id));
  begin
    perform public.apply_tournament_stage_decision(event_id, 'preliminary_draw', null, 'test',
      '{}', '{}', payload, tally, null);
    raise exception 'Expected a legacy Candidate without an Entry to require manual mapping';
  exception when raise_exception then
    if sqlerrm not like '%缺少本届参赛登记%' then raise; end if;
  end;
  insert into public.tournament_entries(tournament_id, root_candidate_id, source_candidate_id, current_candidate_id)
  values (event_id, roots[18], roots[18], roots[18]);

  tally := jsonb_build_array(pg_temp.tournament_tally(screening_id));
  update public.contest_groups set love_vote_weight = 4.5 where id = group_id;
  begin
    perform public.apply_tournament_stage_decision(event_id, 'preliminary_draw', null, 'test',
      '{}', '{}', payload, tally, null);
    raise exception 'Expected stale scoring data to be rejected';
  exception when raise_exception then
    if sqlerrm <> '赛程计票来源已变更，请刷新后重新生成。' then raise; end if;
  end;
  if (select count(*) from public.tournament_entries where tournament_id = event_id) <> 19
    or exists (select 1 from public.tournament_draw_logs where tournament_id = event_id) then
    raise exception 'Stale input created a draw or altered the roster';
  end if;

  tally := jsonb_build_array(pg_temp.tournament_tally(screening_id));
  result := public.apply_tournament_stage_decision(event_id, 'preliminary_draw', null, 'test',
    '{}', '{}', payload, tally, null);
  screening_log_id := (result->>'drawLogId')::uuid;
  select tournament_entry_id into strict screening_loser from public.candidates where id = roots[18];
  select d.tallies into strict decisions from buttervote_private.tournament_draw_decisions d
    where d.draw_log_id = screening_log_id;
  if jsonb_array_length(decisions->0->'scores') <> 18
    or decisions->0->>'loveVoteWeight' <> '4.5'
    or not (decisions->0->'scores' @> jsonb_build_array(jsonb_build_object(
      'candidateId', roots[18], 'entryId', screening_loser, 'score', 0
    )))
    or not exists (select 1 from public.tournament_entries where id = screening_loser and status = 'eliminated')
    or not exists (select 1 from public.tournament_entries where id = inactive_entry and status = 'screening') then
    raise exception 'Screening snapshot must include scored and zero-vote entrants, excluding inactive candidates';
  end if;
  if has_table_privilege('authenticated', 'buttervote_private.tournament_draw_decisions', 'SELECT')
    or has_function_privilege('anon', 'public.get_tournament_tally_source(uuid)', 'EXECUTE')
    or exists (select 1 from public.tournament_draw_logs l where l.id = screening_log_id
      and (l.input ? 'tallies' or l.output ? 'tallies')) then
    raise exception 'Tally sources and decisions must remain private';
  end if;

  perform public.retract_tournament_draw_atomic(event_id, screening_log_id, 'Repeat the screening draw', null);
  if exists (select 1 from public.tournament_entries where tournament_id = event_id and
    (status <> 'screening' or screening_rank is not null or current_candidate_id <> root_candidate_id))
    or not exists (select 1 from public.tournaments where id = event_id and status = 'draft')
    or not exists (select 1 from public.tournament_draw_logs where id = screening_log_id and retracted_at is not null) then
    raise exception 'Screening retraction did not restore entrants and preserve the previous decision';
  end if;

  result := public.apply_tournament_stage_decision(event_id, 'preliminary_draw', null, 'test-redraw',
    jsonb_build_object('advancers', (select jsonb_agg(jsonb_build_object('candidateId', roots[n]))
      from generate_series(1, 17) n)),
    '{}', payload, jsonb_build_array(pg_temp.tournament_tally(screening_id)), null);
  if (result->>'drawLogId')::uuid = screening_log_id
    or (select tournament_entry_id from public.candidates where id = roots[18]) <> screening_loser then
    raise exception 'A redraw must preserve stable Entries and create a new active decision';
  end if;
  preliminary_ids := array(select value::uuid from jsonb_array_elements_text(result->'contestIds'));
  select e.current_candidate_id into strict first_preliminary from public.tournament_entries e where e.id = first_entry;
  select c.tournament_entry_id into strict preliminary_loser from public.candidates c
    where c.inherited_from_candidate_id = roots[5] and c.contest_id = any(preliminary_ids);

  update public.contests set status = 'closed' where id = any(preliminary_ids);
  select jsonb_agg(pg_temp.tournament_tally(id)) into tally from unnest(preliminary_ids) id;
  select jsonb_build_object('tiebreakers', jsonb_agg(jsonb_build_object(
    'preliminaryGroup', 'A', 'candidates', jsonb_build_array(jsonb_build_object('candidateId', first_preliminary)),
    'metadata', jsonb_build_object('tieKind', kind, 'titleSuffix', kind)
  ))) into payload from unnest(array['group_first','advancement']) kind;

  result := public.apply_tournament_stage_decision(event_id, 'preliminary_tiebreaker_generation', null,
    'tiebreaks', '{}', '{}', payload, tally, null);
  log_id := (result->>'drawLogId')::uuid;
  first_tie_ids := array(select value::uuid from jsonb_array_elements_text(result->'contestIds'));
  if (select count(*) from public.candidates
      where contest_id = any(first_tie_ids) and tournament_entry_id = first_entry) <> 2 then
    raise exception 'Each tiebreaker must have a distinct Candidate linked to the same Entry';
  end if;
  perform public.retract_tournament_draw_atomic(event_id, log_id, 'Regenerate the tiebreakers', null);
  if not exists (select 1 from public.tournament_entries where id = first_entry and status = 'preliminary'
    and current_candidate_id = first_preliminary and source_candidate_id = roots[1]) then
    raise exception 'Tiebreaker retraction must restore both preliminary and screening Candidate pointers';
  end if;

  result := public.apply_tournament_stage_decision(event_id, 'preliminary_tiebreaker_generation', null,
    'tiebreaks-again', '{}', '{}', payload, tally, null);
  poll_ids := array(select value::uuid from jsonb_array_elements_text(result->'contestIds'));
  update public.contests set status = 'closed' where id = any(poll_ids);
  select e.current_candidate_id into strict old_current from public.tournament_entries e where e.id = first_entry;
  select jsonb_agg(pg_temp.tournament_tally(id)) into tally from unnest(preliminary_ids || poll_ids) id;
  -- Use the first four members of each actual preliminary Contest.
  select jsonb_agg(jsonb_build_object('entryId', e.id, 'preliminaryGroup', e.preliminary_group,
    'preliminaryRank', e.rank, 'isGroupWinner', e.rank = 1) order by e.preliminary_group, e.rank)
  into prelim_entries
  from (
    select id, preliminary_group, row_number() over (partition by preliminary_group order by screening_rank) rank
    from public.tournament_entries where tournament_id = event_id and status in ('preliminary','tiebreaker')
  ) e where e.rank <= 4;
  select jsonb_agg(jsonb_build_object('slot', n, 'leftSlot', n * 2 - 1, 'rightSlot', n * 2,
    'leftEntryId', prelim_entries->(n * 2 - 2)->'entryId', 'rightEntryId', prelim_entries->(n * 2 - 1)->'entryId'))
  into next_matches from generate_series(1, 8) n;
  payload := jsonb_build_object('entries', prelim_entries, 'matches', next_matches);
  result := public.apply_tournament_stage_decision(event_id, 'knockout_draw', null, 'knockout',
    '{}', '{}', payload, tally, null);
  log_id := (result->>'drawLogId')::uuid;
  select d.tallies into strict decisions from buttervote_private.tournament_draw_decisions d where d.draw_log_id = log_id;
  if jsonb_array_length(decisions) <> 6
    or (select count(*) from jsonb_array_elements(decisions) d where d->>'stageKind' = 'tiebreaker'
      and d->'scores' @> jsonb_build_array(jsonb_build_object('entryId', first_entry))) <> 2
    or not exists (select 1 from public.tournament_entries where id = preliminary_loser and status = 'eliminated') then
    raise exception 'The knockout decision must retain both separate ties and eliminate preliminary non-advancers';
  end if;
  perform public.retract_tournament_draw_atomic(event_id, log_id, 'Repeat knockout draw', null);
  if not exists (select 1 from public.tournament_entries where id = preliminary_loser and status = 'preliminary')
    or not exists (select 1 from public.tournament_entries where id = first_entry and status = 'tiebreaker'
      and preliminary_rank is null and not is_group_winner and current_candidate_id = old_current) then
    raise exception 'Knockout retraction did not restore preliminary losers and tiebreaker standings';
  end if;
  perform public.apply_tournament_stage_decision(event_id, 'knockout_draw', null, 'knockout-again',
    jsonb_build_object('finalists', prelim_entries), '{}', payload, tally, null);
  hidden_tiebreaker := poll_ids[1];

  for source_round, target_round in select * from (values
    ('round_of_16','quarterfinal'), ('quarterfinal','semifinal'), ('semifinal','final')
  ) rounds(source, target) loop
    update public.contests set status = 'closed' where id in (
      select contest_id from public.tournament_matches where tournament_id = event_id and round = source_round
    );
    select jsonb_agg(pg_temp.tournament_tally(m.contest_id)),
      jsonb_agg(jsonb_build_object('matchId', m.id, 'slot', m.slot,
        'winnerEntryId', m.left_entry_id, 'loserEntryId', m.right_entry_id,
        'winnerCandidateId', l.id, 'loserCandidateId', r.id) order by m.slot)
    into tally, source_results
    from public.tournament_matches m
    join public.candidates l on l.contest_id = m.contest_id and l.tournament_entry_id = m.left_entry_id
    join public.candidates r on r.contest_id = m.contest_id and r.tournament_entry_id = m.right_entry_id
    where m.tournament_id = event_id and m.round = source_round;
    select jsonb_agg(jsonb_build_object('round', target_round, 'slot', n, 'sourceRound', source_round,
      'sourceSlots', array[n * 2 - 1, n * 2],
      'leftEntryId', source_results->(n * 2 - 2)->'winnerEntryId',
      'rightEntryId', source_results->(n * 2 - 1)->'winnerEntryId'))
    into next_matches from generate_series(1, jsonb_array_length(source_results) / 2) n;
    if target_round = 'final' then
      next_matches := next_matches || jsonb_build_array(jsonb_build_object(
        'round', 'third_place', 'slot', 1, 'sourceRound', source_round, 'sourceSlots', array[1,2],
        'participant', 'loser', 'leftEntryId', source_results->0->'loserEntryId',
        'rightEntryId', source_results->1->'loserEntryId'
      ));
    end if;
    payload := jsonb_build_object('matches', next_matches, 'sourceResults', source_results);
    result := public.apply_tournament_stage_decision(event_id, 'knockout_round_generation', null,
      target_round, '{}', '{}', payload, tally, null);
    if target_round = 'quarterfinal' then
      perform public.retract_tournament_draw_atomic(event_id, (result->>'drawLogId')::uuid, 'Regenerate Ro8', null);
      if exists (select 1 from public.tournament_matches where tournament_id = event_id and round = source_round
          and (winner_entry_id is not null or loser_entry_id is not null))
        or exists (select 1 from public.tournament_entries where tournament_id = event_id
          and id in (select (r->>'loserEntryId')::uuid from jsonb_array_elements(source_results) r)
          and status <> 'knockout') then
        raise exception 'Follow-up retraction must restore the source outcomes and losing Entries';
      end if;
      perform public.apply_tournament_stage_decision(event_id, 'knockout_round_generation', null,
        target_round, '{}', '{}', payload, tally, null);
    end if;
  end loop;

  update public.contests set status = 'closed' where id in (
    select contest_id from public.tournament_matches where tournament_id = event_id and round in ('final','third_place')
  );
  select jsonb_agg(pg_temp.tournament_tally(m.contest_id)),
    jsonb_agg(jsonb_build_object('matchId', m.id, 'slot', m.slot,
      'winnerEntryId', m.left_entry_id, 'loserEntryId', m.right_entry_id,
      'winnerCandidateId', l.id, 'loserCandidateId', r.id) order by m.round)
  into tally, source_results
  from public.tournament_matches m
  join public.candidates l on l.contest_id = m.contest_id and l.tournament_entry_id = m.left_entry_id
  join public.candidates r on r.contest_id = m.contest_id and r.tournament_entry_id = m.right_entry_id
  where m.tournament_id = event_id and m.round in ('final','third_place');
  champion := (source_results->0->>'winnerEntryId')::uuid;
  payload := jsonb_build_object('sourceResults', source_results);
  perform public.apply_tournament_stage_decision(event_id, 'knockout_finalization', null,
    'final', '{}', '{}', payload, tally, null);
  result := public.apply_tournament_stage_decision(event_id, 'knockout_finalization', null,
    'final', '{}', '{}', payload, tally, null);
  if (result->>'finalizedMatches')::int <> 0
    or not exists (select 1 from public.tournaments where id = event_id and status = 'completed')
    or not exists (select 1 from public.tournament_entries where id = champion and status = 'champion')
    or not exists (select 1 from public.tournament_entries where id = inactive_entry and status = 'screening')
    or (select count(*) from public.tournament_matches where tournament_id = event_id
      and winner_entry_id is not null and round in ('final','third_place')) <> 2
    or (select count(*) from public.tournament_draw_logs where tournament_id = event_id
      and kind = 'knockout_finalization') <> 1 then
    raise exception 'Finalization must settle both matches atomically without rewriting inactive or eliminated entries';
  end if;

  -- Complete the catalog linkage before generating the final standings.
  insert into public.characters(id, name_zh, metadata)
  select roots[n], 'Fixture character ' || n, '{"works":[{"name":"Fixture work"}],"voice_actors":[]}'
  from generate_series(2, 18) n;
  update public.tournament_entries set character_id = root_candidate_id
  where tournament_id = event_id and character_id is null;

  ranking_inputs := public.get_tournament_result_input(event_id);
  if jsonb_array_length(ranking_inputs->'snapshot'->'roster') <> 18
    or jsonb_array_length(ranking_inputs->'snapshot'->'decisions') <> 3
    or ranking_inputs->'snapshot'->'roster' @> jsonb_build_array(jsonb_build_object('entry_id', inactive_entry)) then
    raise exception 'Ranking snapshot includes inactive entrants or retracted decisions';
  end if;
  -- Use the confirmed active roster to test persistence. The ranking formula
  -- itself is covered by the TypeScript tests.
  select jsonb_agg(jsonb_build_object('tournament_entry_id', e->'entry_id',
    'rank_from', position, 'rank_to', position, 'finish_stage', 'Fixture') order by position)
  into placements
  from jsonb_array_elements(ranking_inputs->'snapshot'->'roster') with ordinality roster(e, position);
  begin
    perform public.create_generated_result(event_id, ranking_inputs->>'revision', placements - 0);
    raise exception 'Expected omitted participant to be rejected';
  exception when raise_exception then
    if sqlerrm not like '榜单选手必须与海选结算确认的有效参赛名单一致%' then raise; end if;
  end;
  update public.tournaments set name = 'Changed since preview' where id = event_id;
  begin
    perform public.create_generated_result(event_id, ranking_inputs->>'revision', placements);
    raise exception 'Expected stale generation input to be rejected';
  exception when raise_exception then
    if sqlerrm not like '赛事结算依据已变更%' then raise; end if;
  end;
  ranking_inputs := public.get_tournament_result_input(event_id);
  board_id := public.create_generated_result(event_id, ranking_inputs->>'revision', placements);
  if public.create_generated_result(event_id, 'old revision', '[]') <> board_id
    or public.get_published_result(board_id) is not null
    or (select count(*) from public.result_placements where result_id = board_id) <> 18 then
    raise exception 'Generation must be idempotent and create an entire private draft';
  end if;
  update public.contests set closed_result_visibility = 'public'
  where id in (select s.contest_id from public.tournament_stages s where s.tournament_id = event_id)
    and id <> hidden_tiebreaker;
  begin
    perform public.set_result_publication(board_id, 1, true);
    raise exception 'Expected unpublished tiebreaker to block publication';
  exception when raise_exception then
    if sqlerrm not like '请先公开这些场次的完整结果%' then raise; end if;
  end;
  if public.get_published_result(board_id) is not null then raise exception 'Failed publication leaked the draft'; end if;
  update public.contests set closed_result_visibility = 'public' where id = hidden_tiebreaker;
  perform public.set_result_publication(board_id, 1, true);
  update public.contests set closed_result_visibility = 'admin_only' where id = screening_id;
  if public.get_published_result(board_id) is null then
    raise exception 'Withdrawing a source poll hid an already published board';
  end if;
  corrected_ranks := jsonb_set(jsonb_set(jsonb_set(jsonb_set(placements,
    '{0,rank_from}', '2'), '{0,rank_to}', '2'), '{1,rank_from}', '1'), '{1,rank_to}', '1');
  perform public.save_result(board_id, 2, 'Corrected generated board', null, null, corrected_ranks);
  if public.get_published_result(board_id)->>'title' <> 'Corrected generated board' then
    raise exception 'Published positions cannot be corrected after a source is hidden';
  end if;
end;
$$;

rollback;
