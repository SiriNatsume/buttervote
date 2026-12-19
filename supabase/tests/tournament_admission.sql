-- Run after tournament_admission on local Supabase.
begin;

do $$
declare
  created jsonb;
  event_id uuid;
  poll_id uuid;
  stage_id uuid;
  pending_id uuid := gen_random_uuid();
  conflicting_id uuid := gen_random_uuid();
  independent_poll uuid := gen_random_uuid();
  independent_id uuid := gen_random_uuid();
  direct_id uuid := gen_random_uuid();
  manual_id uuid := gen_random_uuid();
  entry_id uuid;
  version timestamptz;
  duplicate_version timestamptz;
begin
  created := public.create_tournament_and_screening('Admission test', null, 4, false, null);
  event_id := (created->>'tournamentId')::uuid;
  poll_id := (created->>'contestId')::uuid;
  select id into strict stage_id from public.tournament_stages
    where tournament_id = event_id and contest_id = poll_id and kind = 'screening';

  insert into public.nominations(id, contest_id, name, proposed_character, updated_at)
  values (pending_id, poll_id, 'Nominee',
    '{"name_zh":"Profile name","name_original":"Original","name_variants":["Alias"],
      "works":[{"name":"Work","vndb_id":"v123"}],"voice_actors":[{"name":"Actor","vndb_id":"s123"}],"refs":[]}',
    '2000-01-01')
  returning updated_at into version;
  if exists (select 1 from public.tournament_entries where tournament_id = event_id) then
    raise exception 'Pending nominations must not create entries';
  end if;
  begin
    perform public.admit_nominations(jsonb_build_array(jsonb_build_object('id', pending_id,
      'updated_at', '1999-12-31T00:00:00Z')), 'approve');
    raise exception 'Expected a stale review rejection';
  exception when raise_exception then
    if sqlerrm <> '提名资料已变更，请刷新后重新审核。' then raise; end if;
  end;
  perform public.admit_nominations(jsonb_build_array(jsonb_build_object('id', pending_id, 'updated_at', version)), 'approve');
  perform public.admit_nominations(jsonb_build_array(jsonb_build_object('id', pending_id, 'updated_at', version)), 'approve');
  select e.id into strict entry_id from public.tournament_entries e
    join public.candidates c on c.tournament_entry_id = e.id
    where e.tournament_id = event_id and e.character_id = pending_id and c.nomination_id = pending_id;
  if not exists (select 1 from public.characters where id = pending_id
    and name_zh = 'Profile name' and name_original = 'Original' and name_variants = array['Alias']
    and metadata #>> '{works,0,vndb_id}' = 'v123' and metadata #>> '{voice_actors,0,vndb_id}' = 's123') then
    raise exception 'Admission should preserve the submitted Character details and VNDB links';
  end if;

  insert into public.contests(id, title) values (independent_poll, 'Independent');
  insert into public.nominations(id, contest_id, name, updated_at)
    values (independent_id, independent_poll, 'Independent', '2000-01-01');
  insert into public.nominations(id, contest_id, name, selected_character_id, updated_at)
    values (conflicting_id, poll_id, 'Duplicate', pending_id, '2000-01-01')
    returning updated_at into duplicate_version;
  begin
    perform public.admit_nominations(jsonb_build_array(
      jsonb_build_object('id', independent_id, 'updated_at', '2000-01-01'),
      jsonb_build_object('id', conflicting_id, 'updated_at', duplicate_version)), 'approve');
    raise exception 'Expected a duplicate admission rejection';
  exception when raise_exception then
    if sqlerrm not like '该角色已在本届赛事录取%' then raise; end if;
  end;
  if exists (select 1 from public.candidates where nomination_id in (independent_id, conflicting_id)) then
    raise exception 'A failed approval batch must leave all candidates unchanged';
  end if;
  perform public.admit_nominations(jsonb_build_array(
    jsonb_build_object('id', independent_id, 'updated_at', '2000-01-01')), 'approve');
  if exists (select 1 from public.characters where id = independent_id) then
    raise exception 'An independent contest must not create a global profile';
  end if;

  update public.contests set status = 'admin_nominating' where id = poll_id;
  perform public.admit_nominations(jsonb_build_array(jsonb_build_object('id', direct_id, 'create',
    jsonb_build_object('contest_id', poll_id, 'name', 'Direct', 'proposed_character',
      '{"works":[{"name":"Direct work"}]}'::jsonb))), 'direct');
  if not exists (select 1 from public.nominations n join public.candidates c on c.nomination_id = n.id
    where n.id = direct_id and n.status = 'approved' and c.tournament_entry_id is not null) then
    raise exception 'Admin direct entry must atomically approve and create the entry';
  end if;
  perform public.admit_manual_candidate(jsonb_build_object('id', manual_id, 'contest_id', poll_id, 'name', 'Manual'),
    null, '{"works":[{"name":"Manual work"}]}');
  if not exists (select 1 from public.candidates where id = manual_id
    and tournament_entry_id is not null and nomination_id is null) then
    raise exception 'Admin candidate tools must use the same formal admission rules';
  end if;

  update public.contests set status = 'closed' where id = poll_id;
  perform public.create_preliminary_stage_atomic(event_id, stage_id, null, 'fixture', '{}', '{}',
    jsonb_build_array(jsonb_build_object('group', 'A', 'candidates',
      jsonb_build_array(jsonb_build_object('candidateId', pending_id, 'screeningRank', 1)))), null);
  if not exists (
    select 1 from public.tournament_entries e join public.candidates c on c.id = e.current_candidate_id
    where e.id = entry_id and c.id <> pending_id and c.tournament_entry_id = e.id
  ) then
    raise exception 'The existing stage generator must reuse the admitted entry';
  end if;
  if has_function_privilege('authenticated', 'public.admit_nominations(jsonb,text,text)', 'EXECUTE')
    or has_column_privilege('authenticated', 'public.candidates', 'tournament_entry_id', 'UPDATE') then
    raise exception 'Only the authorized writer may admit or change candidate identity';
  end if;
end;
$$;

rollback;
