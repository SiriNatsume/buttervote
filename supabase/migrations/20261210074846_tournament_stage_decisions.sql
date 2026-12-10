-- The generators update this pointer once for each Candidate they create,
-- including each occurrence of a participant in two different tiebreakers.
create or replace function buttervote_private.bind_current_entry_candidate()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.current_candidate_id is not null then
    update public.candidates c set tournament_entry_id = new.id
    where c.id = new.current_candidate_id
      and c.tournament_entry_id is null and c.direct_character_id is null
      and exists (
        select 1 from public.tournament_stages s
        where s.tournament_id = new.tournament_id and s.contest_id = c.contest_id
      )
      and not exists (
        select 1 from public.candidates bound
        where bound.contest_id = c.contest_id and bound.tournament_entry_id = new.id
      );
  end if;
  return null;
end;
$$;

-- One private record per draw. Existing log readers and visibility policies
-- continue to expose only the original input/output projections.
create table buttervote_private.tournament_draw_decisions (
  draw_log_id uuid primary key references public.tournament_draw_logs(id) on delete cascade,
  tallies jsonb not null,
  previous_entries jsonb not null,
  previous_matches jsonb not null,
  previous_status text not null
);
revoke all on buttervote_private.tournament_draw_decisions from public, anon, authenticated;

create function buttervote_private.tournament_tally_source(p_contest_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'contest', jsonb_build_object('id', poll.id, 'status', poll.status,
      'vote_type', poll.vote_type, 'group_id', poll.group_id, 'archived_at', poll.archived_at),
    'loveVoteWeight', g.love_vote_weight,
    'candidates', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'description', c.description,
        'image_path', c.image_path, 'nominator_display_name', c.nominator_display_name,
        'is_active', c.is_active, 'inherited_from_candidate_id', c.inherited_from_candidate_id,
        'tournament_entry_id', c.tournament_entry_id
      ) order by c.created_at, c.id), '[]')
      from public.candidates c where c.contest_id = poll.id and c.is_active
    ),
    'votes', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'contest_id', v.contest_id, 'voter_id', null, 'payload', v.payload,
        'created_at', v.created_at) order by v.created_at, v.id), '[]')
      from public.votes v where v.contest_id = poll.id
    ),
    'loveAllocations', (
      select coalesce(jsonb_agg(jsonb_build_object('vote_id', a.vote_id, 'candidate_id', a.candidate_id)
        order by a.id), '[]')
      from public.love_vote_allocations a where a.contest_id = poll.id and poll.group_id is not null
    )
  )
  from public.contests poll left join public.contest_groups g on g.id = poll.group_id
  where poll.id = p_contest_id;
$$;

-- Read the tally inputs and its revision in the same MVCC snapshot. The
-- application keeps using the existing tally and tie-breaking functions.
create function public.get_tournament_tally_source(p_contest_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select data || jsonb_build_object('revision', md5(data::text))
  from (select buttervote_private.tournament_tally_source(p_contest_id) as data offset 0) source;
$$;

create function buttervote_private.lock_and_verify_tournament_tallies(
  p_tournament_id uuid, p_tallies jsonb
) returns uuid[] language plpgsql set search_path = '' as $$
declare
  source_ids uuid[];
  tally jsonb;
  tally_source jsonb;
  candidate_ids uuid[];
  tally_candidate_ids uuid[];
  unbound public.candidates;
begin
  select coalesce(array_agg(distinct (item->>'contestId')::uuid), '{}')
  into source_ids from jsonb_array_elements(p_tallies) item;
  if cardinality(source_ids) <> jsonb_array_length(p_tallies) then
    raise exception '赛程计票来源重复。';
  end if;

  -- Ballot submission and supplementation also lock the Contest. Lock the
  -- rows that can be edited independently and then re-read the revision.
  perform 1 from public.contests where id = any(source_ids) order by id for update;
  perform 1 from public.contest_groups where id in (
    select group_id from public.contests where id = any(source_ids)
  ) order by id for share;
  perform 1 from public.candidates where contest_id = any(source_ids) order by id for share;

  select c.* into unbound
  from public.candidates c
  left join public.tournament_entries e on e.id = c.tournament_entry_id and e.tournament_id = p_tournament_id
  where c.contest_id = any(source_ids) and c.is_active and e.id is null
  order by c.contest_id, c.id limit 1;
  if found then
    raise exception '投票 % 的候选项「%」（%）缺少本届参赛登记，请先核对并补齐关联。',
      unbound.contest_id, unbound.name, unbound.id;
  end if;

  perform 1 from public.votes where contest_id = any(source_ids) order by id for share;
  perform 1 from public.love_vote_allocations where contest_id = any(source_ids) order by id for share;

  for tally in select value from jsonb_array_elements(p_tallies) loop
    if not exists (
      select 1 from public.tournament_stages
      where tournament_id = p_tournament_id and contest_id = (tally->>'contestId')::uuid
    ) then
      raise exception '赛程计票来源不属于当前赛事。';
    end if;

    tally_source := buttervote_private.tournament_tally_source((tally->>'contestId')::uuid);
    select coalesce(array_agg((item->>'id')::uuid order by item->>'id'), '{}') into candidate_ids
      from jsonb_array_elements(tally_source->'candidates') item;
    select coalesce(array_agg((item->>'candidateId')::uuid order by item->>'candidateId'), '{}')
      into tally_candidate_ids from jsonb_array_elements(tally->'scores') item;
    if tally_source->'contest'->>'archived_at' is not null
      or tally_source->'contest'->>'status' not in ('closed', 'published')
      or md5(tally_source::text) is distinct from tally->>'revision'
      or tally_source->'contest'->'vote_type' is distinct from tally->'voteType'
      or (tally_source->>'loveVoteWeight')::double precision is distinct from
         (tally->>'loveVoteWeight')::double precision
      or tally->>'loveVoteScoreMode' is distinct from 'weighted'
      or candidate_ids <> tally_candidate_ids then
      raise exception '赛程计票来源已变更，请刷新后重新生成。';
    end if;
  end loop;
  return source_ids;
end;
$$;

create function buttervote_private.tournament_entry_state(p_entry public.tournament_entries)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', p_entry.id, 'status', p_entry.status,
    'current_candidate_id', p_entry.current_candidate_id, 'source_candidate_id', p_entry.source_candidate_id,
    'screening_rank', p_entry.screening_rank, 'preliminary_group', p_entry.preliminary_group,
    'preliminary_rank', p_entry.preliminary_rank, 'is_group_winner', p_entry.is_group_winner);
$$;

create function buttervote_private.record_tournament_decision(
  p_log_id uuid, p_tallies jsonb, p_previous_entries jsonb,
  p_previous_matches jsonb, p_previous_status text
) returns void language sql set search_path = '' as $$
  insert into buttervote_private.tournament_draw_decisions
    (draw_log_id, tallies, previous_entries, previous_matches, previous_status)
  values (
    p_log_id,
    (
      select coalesce(jsonb_agg((tally - 'revision' - 'scores') || jsonb_build_object(
        'stageId', s.id, 'stageKind', s.kind, 'stageMetadata', s.metadata, 'scores', (
          select coalesce(jsonb_agg(score || jsonb_build_object('entryId', c.tournament_entry_id)
            order by score->>'candidateId'), '[]')
          from jsonb_array_elements(tally->'scores') score
          join public.candidates c on c.id = (score->>'candidateId')::uuid and c.contest_id = s.contest_id
        )
      ) order by s.sequence, s.id), '[]')
      from jsonb_array_elements(p_tallies) tally
      join public.tournament_draw_logs log on log.id = p_log_id
      join public.tournament_stages s on s.contest_id = (tally->>'contestId')::uuid
        and s.tournament_id = log.tournament_id
    ),
    (
      select coalesce(jsonb_agg(old), '[]')
      from jsonb_array_elements(p_previous_entries) old
      join public.tournament_entries e on e.id = (old->>'id')::uuid
      where old <> buttervote_private.tournament_entry_state(e)
    ),
    p_previous_matches, p_previous_status
  );
$$;

create function buttervote_private.validate_tournament_match_results(
  p_tournament_id uuid, p_results jsonb, p_source_ids uuid[]
) returns jsonb language plpgsql set search_path = '' as $$
declare
  previous_matches jsonb := '[]';
  resolution jsonb;
  m public.tournament_matches;
  winner_id uuid;
  loser_id uuid;
begin
  for resolution in select value from jsonb_array_elements(p_results) loop
    select * into m from public.tournament_matches
    where id = (resolution->>'matchId')::uuid and tournament_id = p_tournament_id
    for update;
    winner_id := (resolution->>'winnerEntryId')::uuid;
    loser_id := (resolution->>'loserEntryId')::uuid;
    if not found or winner_id is null or loser_id is null or winner_id = loser_id
      or m.slot is distinct from (resolution->>'slot')::integer
      or m.id in (select (item->>'id')::uuid from jsonb_array_elements(previous_matches) item)
      or (m.winner_entry_id is not null and m.winner_entry_id <> winner_id)
      or (m.loser_entry_id is not null and m.loser_entry_id <> loser_id) then
      raise exception '正赛来源场次或胜负已变更，请刷新后重新结算。';
    end if;
    if m.winner_entry_id is null or m.loser_entry_id is null then
      if m.contest_id is null or not (m.contest_id = any(p_source_ids))
        or m.left_entry_id is null or m.right_entry_id is null
        or winner_id not in (m.left_entry_id, m.right_entry_id)
        or loser_id not in (m.left_entry_id, m.right_entry_id)
        or not exists (
          select 1 from public.candidates c where c.contest_id = m.contest_id and c.is_active
            and c.tournament_entry_id = winner_id and c.id = (resolution->>'winnerCandidateId')::uuid
        )
        or not exists (
          select 1 from public.candidates c where c.contest_id = m.contest_id and c.is_active
            and c.tournament_entry_id = loser_id and c.id = (resolution->>'loserCandidateId')::uuid
        ) then
        raise exception '正赛来源场次选手或计票来源不完整。';
      end if;
    end if;
    previous_matches := previous_matches || jsonb_build_array(jsonb_build_object(
      'id', m.id, 'winner_entry_id', m.winner_entry_id, 'loser_entry_id', m.loser_entry_id
    ));
  end loop;
  return previous_matches;
end;
$$;

create function buttervote_private.finalize_tournament_matches(
  p_tournament_id uuid, p_seed text, p_created_by uuid, p_results jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  final_match public.tournament_matches;
  champion_id uuid;
  finalized_matches jsonb;
  contest_ids jsonb;
  log_id uuid;
begin
  select m.* into final_match
  from public.tournament_matches m
  join public.contests c on c.id = m.contest_id and c.archived_at is null
  where m.tournament_id = p_tournament_id and m.round = 'final';

  if not found or exists (
    select 1
    from public.tournament_matches m
    join public.contests c on c.id = m.contest_id and c.archived_at is null
    where m.tournament_id = p_tournament_id and m.round in ('final', 'third_place')
      and not exists (
        select 1 from jsonb_array_elements(p_results) r where (r->>'matchId')::uuid = m.id
      )
  ) or exists (
    select 1
    from jsonb_array_elements(p_results) r
    join public.tournament_matches m on m.id = (r->>'matchId')::uuid
    left join public.contests c on c.id = m.contest_id
    where m.round not in ('final', 'third_place') or c.id is null or c.archived_at is not null
  ) then
    raise exception '冠军赛或季军赛场次不完整。';
  end if;

  with settled as (
    update public.tournament_matches m set
      winner_entry_id = (r->>'winnerEntryId')::uuid, loser_entry_id = (r->>'loserEntryId')::uuid
    from jsonb_array_elements(p_results) r
    where m.id = (r->>'matchId')::uuid and m.tournament_id = p_tournament_id
    returning m.*
  )
  select jsonb_agg(jsonb_build_object(
    'round', s.round, 'matchId', s.id, 'slot', s.slot, 'contestId', s.contest_id,
    'winnerEntryId', s.winner_entry_id, 'loserEntryId', s.loser_entry_id
  ) order by s.round), jsonb_agg(s.contest_id order by s.round),
    (array_agg(s.winner_entry_id) filter (where s.round = 'final'))[1]
  into finalized_matches, contest_ids, champion_id from settled s;

  update public.tournament_entries set status = case when id = champion_id then 'champion' else 'eliminated' end
  where tournament_id = p_tournament_id and (id = champion_id or status = 'knockout');
  update public.tournaments set status = 'completed' where id = p_tournament_id;

  insert into public.tournament_draw_logs(tournament_id, stage_id, kind, seed, input, output, created_by)
  values (
    p_tournament_id, final_match.stage_id, 'knockout_finalization', p_seed,
    jsonb_build_object('tournamentId', p_tournament_id,
      'rounds', (select jsonb_agg(r->'round') from jsonb_array_elements(finalized_matches) r),
      'matches', (select jsonb_agg(r - 'winnerEntryId' - 'loserEntryId') from jsonb_array_elements(finalized_matches) r)),
    jsonb_build_object('finalizedMatches', (select jsonb_agg(r - 'contestId') from jsonb_array_elements(finalized_matches) r),
      'championEntryId', champion_id),
    p_created_by
  ) returning id into log_id;

  return jsonb_build_object('drawLogId', log_id, 'contestIds', contest_ids,
    'finalizedMatches', jsonb_array_length(finalized_matches));
end;
$$;

create function public.apply_tournament_stage_decision(
  p_tournament_id uuid, p_kind text, p_target_group_id uuid, p_seed text,
  p_input jsonb, p_output jsonb, p_payload jsonb, p_tallies jsonb, p_created_by uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  event public.tournaments;
  source_ids uuid[];
  screening_id uuid;
  previous_entries jsonb;
  previous_matches jsonb := '[]';
  result jsonb;
  created_contest_ids uuid[];
  log_id uuid;
begin
  select * into event from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception '赛事不存在。'; end if;
  if event.status = 'completed' then
    if p_kind = 'knockout_finalization' and not exists (
      select 1 from public.tournament_matches m
      join public.contests c on c.id = m.contest_id and c.archived_at is null
      where m.tournament_id = p_tournament_id and m.round in ('final', 'third_place')
        and (m.winner_entry_id is null or m.loser_entry_id is null)
    ) then
      return jsonb_build_object('finalizedMatches', 0, 'contestIds', coalesce((
        select jsonb_agg(m.contest_id order by m.round) from public.tournament_matches m
        join public.contests c on c.id = m.contest_id and c.archived_at is null
        where m.tournament_id = p_tournament_id and m.round in ('final', 'third_place')
      ), '[]'));
    end if;
    raise exception '该赛事已结束。';
  end if;
  if jsonb_typeof(p_tallies) is distinct from 'array' then
    raise exception '缺少赛程计票来源。';
  end if;
  source_ids := buttervote_private.lock_and_verify_tournament_tallies(p_tournament_id, p_tallies);

  if p_kind = 'preliminary_draw' then
    select contest_id into screening_id from public.tournament_stages where
      id = (p_payload->>'screeningStageId')::uuid and tournament_id = p_tournament_id and kind = 'screening';
    if screening_id is null or source_ids <> array[screening_id] then
      raise exception '缺少海选计票来源。';
    end if;
  elsif p_kind in ('preliminary_tiebreaker_generation', 'knockout_draw') then
    if cardinality(source_ids) = 0 or exists (
      select 1 from public.tournament_stages s join public.contests c on c.id = s.contest_id
      where s.tournament_id = p_tournament_id and s.kind = 'preliminary' and c.archived_at is null
        and not (s.contest_id = any(source_ids))
    ) or exists (
      select 1 from public.tournament_stages s
      where s.tournament_id = p_tournament_id and s.contest_id = any(source_ids)
        and s.kind <> 'preliminary' and (p_kind <> 'knockout_draw' or s.kind <> 'tiebreaker')
    ) then
      raise exception '预赛或加赛计票来源不完整。';
    end if;
  elsif p_kind in ('knockout_round_generation', 'knockout_finalization') then
    previous_matches := buttervote_private.validate_tournament_match_results(
      p_tournament_id, p_payload->'sourceResults', source_ids
    );
  end if;

  select coalesce(jsonb_agg(buttervote_private.tournament_entry_state(e)), '[]')
  into previous_entries from public.tournament_entries e where e.tournament_id = p_tournament_id;

  case p_kind
    when 'preliminary_draw' then
      result := public.create_preliminary_stage_atomic(p_tournament_id, (p_payload->>'screeningStageId')::uuid,
        p_target_group_id, p_seed, p_input, p_output, p_payload->'groups', p_created_by);
      update public.tournament_entries e set status = 'eliminated'
      from public.candidates c
      where c.contest_id = screening_id and c.is_active and c.tournament_entry_id = e.id
        and e.tournament_id = p_tournament_id and e.status = 'screening';
    when 'preliminary_tiebreaker_generation' then
      result := public.create_preliminary_tiebreakers_atomic(p_tournament_id, p_target_group_id, p_seed,
        p_input, p_output, p_payload->'tiebreakers', p_created_by);
      update public.contests c set title = c.title || ' ' || (s.metadata->>'titleSuffix')
      from public.tournament_stages s
      where s.contest_id = c.id and s.metadata->>'titleSuffix' is not null
        and c.id in (select value::uuid from jsonb_array_elements_text(result->'contestIds'));
    when 'knockout_draw' then
      result := public.create_knockout_stage_atomic(p_tournament_id, p_target_group_id, p_seed,
        p_input, p_output, p_payload->'entries', p_payload->'matches', p_created_by);
    when 'knockout_round_generation' then
      result := public.create_knockout_followup_matches_atomic(p_tournament_id, p_target_group_id, p_seed,
        p_input, p_output, p_payload->'sourceResults', p_payload->'matches', p_created_by);
      created_contest_ids := array(select value::uuid from jsonb_array_elements_text(result->'contestIds'));
      update public.tournament_entries e set status = 'eliminated'
      where e.tournament_id = p_tournament_id and e.status = 'knockout'
        and e.id in (select (r->>'loserEntryId')::uuid from jsonb_array_elements(p_payload->'sourceResults') r)
        and not exists (
          select 1 from public.tournament_matches m where m.contest_id = any(created_contest_ids)
            and e.id in (m.left_entry_id, m.right_entry_id)
        );
    when 'knockout_finalization' then
      result := buttervote_private.finalize_tournament_matches(
        p_tournament_id, p_seed, p_created_by, p_payload->'sourceResults'
      );
    else
      raise exception '无效的赛程决策。';
  end case;

  log_id := (result->>'drawLogId')::uuid;
  update public.tournament_draw_logs set created_at = clock_timestamp() where id = log_id;
  perform buttervote_private.record_tournament_decision(
    log_id, p_tallies, previous_entries, previous_matches, event.status
  );
  return result;
end;
$$;

alter function public.retract_tournament_draw_atomic(uuid, uuid, text, uuid) set schema buttervote_private;

create function public.retract_tournament_draw_atomic(
  p_tournament_id uuid, p_draw_log_id uuid, p_reason text, p_retracted_by uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  decision buttervote_private.tournament_draw_decisions;
begin
  perform 1 from public.tournaments where id = p_tournament_id for update;
  perform 1 from public.contests c
  where c.id in (select s.contest_id from public.tournament_stages s where s.tournament_id = p_tournament_id)
  order by c.id for update;
  result := buttervote_private.retract_tournament_draw_atomic(p_tournament_id, p_draw_log_id, p_reason, p_retracted_by);
  select * into decision from buttervote_private.tournament_draw_decisions where draw_log_id = p_draw_log_id;
  if found then
    update public.tournament_entries e set
      status = old.status, current_candidate_id = old.current_candidate_id,
      source_candidate_id = old.source_candidate_id, screening_rank = old.screening_rank,
      preliminary_group = old.preliminary_group, preliminary_rank = old.preliminary_rank,
      is_group_winner = old.is_group_winner
    from jsonb_populate_recordset(null::public.tournament_entries, decision.previous_entries) old
    where e.id = old.id and e.tournament_id = p_tournament_id;

    update public.tournament_matches m set
      winner_entry_id = old.winner_entry_id, loser_entry_id = old.loser_entry_id
    from jsonb_populate_recordset(null::public.tournament_matches, decision.previous_matches) old
    where m.id = old.id and m.tournament_id = p_tournament_id;

    update public.tournaments set status = decision.previous_status
    where id = p_tournament_id and status <> decision.previous_status;
  end if;
  return result;
end;
$$;

revoke all on function public.get_tournament_tally_source(uuid),
  public.apply_tournament_stage_decision(uuid, text, uuid, text, jsonb, jsonb, jsonb, jsonb, uuid),
  public.retract_tournament_draw_atomic(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.get_tournament_tally_source(uuid),
  public.apply_tournament_stage_decision(uuid, text, uuid, text, jsonb, jsonb, jsonb, jsonb, uuid),
  public.retract_tournament_draw_atomic(uuid, uuid, text, uuid) to service_role;
revoke all on function buttervote_private.retract_tournament_draw_atomic(uuid, uuid, text, uuid)
  from service_role;
revoke all on function buttervote_private.tournament_tally_source(uuid),
  buttervote_private.lock_and_verify_tournament_tallies(uuid, jsonb),
  buttervote_private.tournament_entry_state(public.tournament_entries),
  buttervote_private.record_tournament_decision(uuid, jsonb, jsonb, jsonb, text),
  buttervote_private.validate_tournament_match_results(uuid, jsonb, uuid[]),
  buttervote_private.finalize_tournament_matches(uuid, text, uuid, jsonb)
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
