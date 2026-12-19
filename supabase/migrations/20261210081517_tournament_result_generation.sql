-- The confirmed draw scores are the ranking inputs. A later change to a
-- group's weight, ballot, or Candidate activity does not re-score the draw.
create function buttervote_private.tournament_result_input(p_tournament_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  with stages as (
    select s.id, s.kind, s.contest_id, s.sequence, s.metadata->>'preliminaryGroup' as preliminary_group,
      c.title, coalesce(c.status in ('closed', 'published'), false) as ended
    from public.tournament_stages s
    left join public.contests c on c.id = s.contest_id
    where s.tournament_id = p_tournament_id and c.archived_at is null
  ), matches as (
    select m.id, m.round, m.slot, m.stage_id, m.contest_id,
      m.left_entry_id, m.right_entry_id, m.winner_entry_id, m.loser_entry_id
    from public.tournament_matches m
    left join public.contests c on c.id = m.contest_id
    where m.tournament_id = p_tournament_id and c.archived_at is null
  ), decisions as (
    select l.id, l.kind, l.stage_id, d.tallies,
      case when l.kind = 'preliminary_draw' then l.input->'advancers' end as screening_advancers,
      case when l.kind = 'knockout_draw' then l.input->'finalists' end as preliminary_advancers,
      case when l.kind = 'knockout_finalization' then
        coalesce(c.voting_ends_at, l.created_at) at time zone 'Asia/Shanghai'
      end::date as event_date
    from public.tournament_draw_logs l
    left join buttervote_private.tournament_draw_decisions d on d.draw_log_id = l.id
    left join stages s on s.id = l.stage_id
    left join public.contests c on c.id = s.contest_id
    where l.tournament_id = p_tournament_id and l.retracted_at is null
      and l.kind in ('preliminary_draw', 'knockout_draw', 'knockout_finalization')
  ), scored_candidates as (
    select d.kind, (tally->>'contestId')::uuid as contest_id,
      (score->>'candidateId')::uuid as candidate_id, (score->>'entryId')::uuid as entry_id
    from decisions d
    cross join lateral jsonb_array_elements(d.tallies) tally
    cross join lateral jsonb_array_elements(tally->'scores') score
    where d.kind in ('preliminary_draw', 'knockout_draw')
  ), counted as (
    select x.*, c.name, e.character_id,
      (c.id is not null and e.id is not null) as valid
    from scored_candidates x
    left join public.candidates c on c.id = x.candidate_id and c.contest_id = x.contest_id
      and c.tournament_entry_id = x.entry_id
    left join public.tournament_entries e on e.id = x.entry_id and e.tournament_id = p_tournament_id
  )
  select jsonb_build_object(
    'id', t.id, 'name', t.name, 'status', t.status,
    'stages', (select coalesce(jsonb_agg(to_jsonb(s) order by s.sequence, s.id), '[]') from stages s),
    'matches', (select coalesce(jsonb_agg(to_jsonb(m) order by m.round, m.slot, m.id), '[]') from matches m),
    'decisions', (select coalesce(jsonb_agg(to_jsonb(d) order by d.kind, d.id), '[]') from decisions d),
    'roster', (
      select coalesce(jsonb_agg(jsonb_build_object('entry_id', x.entry_id, 'candidate_id', x.candidate_id,
        'name', x.name, 'character_id', x.character_id) order by x.entry_id, x.candidate_id), '[]')
      from counted x where x.kind = 'preliminary_draw'
    ),
    'unresolved_candidates', (
      select coalesce(jsonb_agg(jsonb_build_object('contest_id', x.contest_id, 'candidate_id', x.candidate_id)
        order by x.contest_id, x.candidate_id), '[]') from counted x where not x.valid
    )
  ) from public.tournaments t where t.id = p_tournament_id;
$$;

create function public.get_tournament_result_input(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  existing_id uuid;
  snapshot jsonb;
begin
  select id into existing_id from public.results where tournament_id = p_tournament_id;
  if found then return jsonb_build_object('resultId', existing_id); end if;
  snapshot := buttervote_private.tournament_result_input(p_tournament_id);
  if snapshot is null then raise exception '赛事不存在。'; end if;
  return jsonb_build_object('snapshot', snapshot, 'revision', md5(snapshot::text));
end;
$$;

create function public.create_generated_result(p_tournament_id uuid, p_input_revision text, p_placements jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  board public.results;
  snapshot jsonb;
  roster_ids uuid[];
  placement_ids uuid[];
  source_ids uuid[];
  decision_ids uuid[];
  finished_on date;
begin
  perform 1 from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception '赛事不存在。'; end if;
  select * into board from public.results where tournament_id = p_tournament_id;
  if found then return board.id; end if;

  -- Match the lock order of stage generation/retraction and Entry correction.
  perform 1 from public.contests c where c.id in (
    select contest_id from public.tournament_stages where tournament_id = p_tournament_id
    union
    select contest_id from public.tournament_matches where tournament_id = p_tournament_id
  ) order by c.id for update;
  perform 1 from public.tournament_entries where tournament_id = p_tournament_id order by id for share;
  perform 1 from public.tournament_matches where tournament_id = p_tournament_id order by id for share;
  perform 1 from public.tournament_draw_logs where tournament_id = p_tournament_id order by id for share;

  snapshot := buttervote_private.tournament_result_input(p_tournament_id);
  if md5(snapshot::text) is distinct from p_input_revision then
    raise exception '赛事结算依据已变更，请刷新后重新生成。';
  end if;
  if snapshot->>'status' <> 'completed' or jsonb_typeof(p_placements) is distinct from 'array'
    or jsonb_array_length(snapshot->'unresolved_candidates') <> 0 then
    raise exception '赛事或参赛者尚未结算完整。';
  end if;
  if jsonb_array_length(snapshot->'decisions') <> 3
    or not (snapshot->'decisions' @> '[{"kind":"preliminary_draw"},{"kind":"knockout_draw"},{"kind":"knockout_finalization"}]'::jsonb)
    or jsonb_array_length(snapshot->'matches') <> 16
    or not (snapshot->'matches' @> '[{"round":"final"},{"round":"third_place"}]'::jsonb)
    or exists (
      select 1 from jsonb_array_elements(snapshot->'matches') m
      where m->>'winner_entry_id' is null or m->>'loser_entry_id' is null or m->>'contest_id' is null
    ) then
    raise exception '请先确认所有正式赛程和冠军赛、季军赛的结算记录。';
  end if;

  select array_agg((row->>'entry_id')::uuid order by (row->>'entry_id')::uuid)
    into roster_ids from jsonb_array_elements(snapshot->'roster') row;
  select array_agg(p.tournament_entry_id order by p.tournament_entry_id)
    into placement_ids from jsonb_populate_recordset(null::public.result_placements, p_placements) p;
  if cardinality(coalesce(roster_ids, '{}')) = 0 or roster_ids is distinct from placement_ids then
    raise exception '榜单选手必须与海选结算确认的有效参赛名单一致。';
  end if;

  select array_agg(distinct contest_id order by contest_id) into source_ids from (
    select (tally->>'contestId')::uuid contest_id
    from jsonb_array_elements(snapshot->'decisions') decision
    cross join lateral jsonb_array_elements(coalesce(nullif(decision->'tallies', 'null'), '[]')) tally
    where decision->>'kind' in ('preliminary_draw', 'knockout_draw')
    union
    select (match->>'contest_id')::uuid from jsonb_array_elements(snapshot->'matches') match
  ) sources;
  select array_agg((decision->>'id')::uuid order by decision->>'kind'),
    max((decision->>'event_date')::date)
  into decision_ids, finished_on from jsonb_array_elements(snapshot->'decisions') decision;

  insert into public.results(title, event_date, tournament_id, rule_version)
  values (left(snapshot->>'name', 155) || ' 最终排名', finished_on, p_tournament_id, 'ro16-bronze-v1')
  returning * into board;
  insert into public.result_placements(result_id, tournament_entry_id, rank_from, rank_to, finish_stage, display_name)
  select board.id, p.tournament_entry_id, p.rank_from, p.rank_to, p.finish_stage, nullif(left(roster->>'name', 160), '')
  from jsonb_populate_recordset(null::public.result_placements, p_placements) p
  join jsonb_array_elements(snapshot->'roster') roster on (roster->>'entry_id')::uuid = p.tournament_entry_id;
  perform buttervote_private.validate_result_placements(board, true);
  insert into buttervote_private.result_generation_sources(result_id, contest_ids, draw_log_ids, input_revision)
  values (board.id, source_ids, decision_ids, p_input_revision);
  return board.id;
end;
$$;

revoke all on function buttervote_private.tournament_result_input(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.get_tournament_result_input(uuid), public.create_generated_result(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.get_tournament_result_input(uuid), public.create_generated_result(uuid, text, jsonb)
  to service_role;

notify pgrst, 'reload schema';
