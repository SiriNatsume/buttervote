create or replace function public.create_tournament_and_screening(
  p_name text, p_group_id uuid, p_max_choices int, p_image_required boolean, p_created_by uuid
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  event_id uuid;
  poll_id uuid;
begin
  insert into public.tournaments(name, created_by, config)
  values (p_name, p_created_by, '{"format":"butter_vote_tournament_v1","stages":{"screening":{"durationHours":72,"advancerLimit":48},"preliminary":{"durationHours":72,"maxChoices":4},"tiebreaker":{"durationHours":24,"maxChoices":1},"knockout":{"durationHours":48,"maxChoices":1}}}')
  returning id into event_id;

  insert into public.contests(title, group_id, status, vote_type, max_choices, nomination_image_required, created_by)
  values (p_name || ' 海选', p_group_id, 'draft', 'multiple', p_max_choices, p_image_required, p_created_by)
  returning id into poll_id;

  insert into public.tournament_stages (tournament_id, contest_id, group_id, sequence, kind, metadata)
  values (event_id, poll_id, p_group_id, 1, 'screening', '{"durationHours":72,"advancerLimit":48}');

  return jsonb_build_object('tournamentId', event_id, 'contestId', poll_id);
end;
$$;

create or replace function buttervote_private.formal_tournament(p_contest_id uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  owners uuid[];
begin
  select array_agg(distinct owner) into owners from (
    select tournament_id as owner from public.tournament_stages where contest_id = p_contest_id
    union
    select tournament_id from public.tournament_matches where contest_id = p_contest_id
  ) matches;
  if cardinality(owners) > 1 then
    raise exception '该投票关联多个赛事，请先核对赛程归属。';
  end if;
  return owners[1];
end;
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

  select array_agg(distinct current_ref.character_id) into matched
  from public.character_external_refs current_ref
  join jsonb_to_recordset(refs) as ref(provider text, external_id text)
    on ref.provider = current_ref.provider and ref.external_id = current_ref.external_id;
  if cardinality(matched) > 1 or (character is not null and matched[1] <> character) then
    raise exception '外部条目指向不同的本站角色，请核实后重试。';
  end if;
  character := coalesce(character, matched[1]);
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
        'voice_actors', '[]'::jsonb, 'description', p_candidate.description));
      if not buttervote_private.valid_character_metadata(metadata) then
        raise exception '新角色需要至少一个已确认的所属作品。';
      end if;
      character := p_candidate.id;
      insert into public.characters(id, name_zh, name_original, avatar_path, metadata)
      values (character, coalesce(nullif(p_proposal->>'name_zh', ''), p_candidate.name),
        nullif(p_proposal->>'name_original', ''), p_avatar_path, metadata);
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

create or replace function public.admit_nominations(p_requests jsonb, p_action text, p_reason text default null)
returns uuid[] language plpgsql set search_path = '' as $$
declare
  request jsonb;
  nomination public.nominations;
  candidate public.candidates;
  poll public.contests;
  proposal jsonb;
  selected uuid;
  result uuid[] := '{}';
  poll_ids uuid[];
begin
  if p_action not in ('approve','reject','direct') or jsonb_typeof(p_requests) is distinct from 'array'
    or jsonb_array_length(p_requests) = 0
    or (select count(distinct r->>'id') from jsonb_array_elements(p_requests) r) <> jsonb_array_length(p_requests)
  then raise exception '审核请求无效。'; end if;

  select array_agg(distinct poll_id) into poll_ids from (
    select n.contest_id as poll_id from public.nominations n join jsonb_array_elements(p_requests) r
      on n.id = (r->>'id')::uuid
    union
    select (r->'create'->>'contest_id')::uuid from jsonb_array_elements(p_requests) r where r ? 'create'
  ) polls;
  perform 1 from public.tournaments where id in (
    select buttervote_private.formal_tournament(id) from unnest(poll_ids) as ids(id)
  ) order by id for update;
  perform 1 from public.contests where id = any(poll_ids) order by id for update;
  perform 1 from public.nominations where id in (
    select (r->>'id')::uuid from jsonb_array_elements(p_requests) r
  ) order by id for update;

  for request in select r from jsonb_array_elements(p_requests) r order by r->>'id' loop
    select * into nomination from public.nominations where id = (request->>'id')::uuid;
    if not found and p_action = 'direct' then
      nomination := jsonb_populate_record(null::public.nominations, request->'create');
      nomination.id := (request->>'id')::uuid;
      if not exists (select 1 from public.contests where id = nomination.contest_id and status = 'admin_nominating') then
        raise exception '活动当前不接受管理员提名。';
      end if;
      insert into public.nominations (id, contest_id, submitter_id, name, description, status,
        nominator_display_name, image_path, image_width, image_height, image_size, selected_character_id, proposed_character)
      values (nomination.id, nomination.contest_id, nomination.submitter_id, nomination.name, nomination.description,
        'pending', nomination.nominator_display_name, nomination.image_path, nomination.image_width,
        nomination.image_height, nomination.image_size, nomination.selected_character_id, nomination.proposed_character)
      returning * into nomination;
    elsif not found then
      raise exception '提名不存在。';
    elsif p_action = 'direct' and (nomination.submitter_id is distinct from (request->'create'->>'submitter_id')::uuid
      or nomination.contest_id is distinct from (request->'create'->>'contest_id')::uuid) then
      raise exception '提名标识无效。';
    elsif p_action <> 'direct' and nomination.status = 'pending'
      and nomination.updated_at is distinct from (request->>'updated_at')::timestamptz then
      raise exception '提名资料已变更，请刷新后重新审核。';
    end if;

    if p_action = 'reject' and nomination.status = 'rejected'
      or p_action <> 'reject' and nomination.status = 'approved' then
      result := array_append(result, nomination.contest_id);
      continue;
    end if;
    if nomination.status <> 'pending' then raise exception '只能审核待审核提名。'; end if;

    if p_action = 'reject' then
      update public.nominations set status = 'rejected', rejection_reason = p_reason, rejected_at = now()
      where id = nomination.id;
    else
      select * into poll from public.contests where id = nomination.contest_id;
      selected := coalesce((request->>'character_id')::uuid, nomination.selected_character_id);
      proposal := coalesce(nomination.proposed_character, '{}'::jsonb) || coalesce(request->'proposal', '{}'::jsonb);
      candidate := null;
      candidate.id := nomination.id;
      candidate.contest_id := nomination.contest_id;
      candidate.nomination_id := nomination.id;
      candidate.name := nomination.name;
      candidate.description := nomination.description;
      candidate.nominator_display_name := nomination.nominator_display_name;
      candidate.nominator_note := nomination.nominator_note;
      candidate.image_path := nomination.image_path;
      candidate.image_width := nomination.image_width;
      candidate.image_height := nomination.image_height;
      candidate.image_size := nomination.image_size;
      if candidate.image_path is null and selected is not null then
        select avatar_path into candidate.image_path from public.characters where id = selected;
      end if;
      if poll.nomination_image_required and candidate.image_path is null then
        raise exception '该活动要求提名图片，请先补充图片。';
      end if;
      perform buttervote_private.admit_candidate(candidate, selected, proposal, request->>'avatar_path');
      update public.nominations set status = 'approved', rejection_reason = null, rejected_at = null
      where id = nomination.id;
    end if;
    result := array_append(result, nomination.contest_id);
  end loop;
  return result;
end;
$$;

create or replace function public.admit_manual_candidate(
  p_candidate jsonb, p_character_id uuid, p_proposal jsonb, p_avatar_path text default null
)
returns uuid language plpgsql set search_path = '' as $$
declare
  candidate public.candidates := jsonb_populate_record(null::public.candidates, p_candidate);
begin
  perform 1 from public.tournaments where id = buttervote_private.formal_tournament(candidate.contest_id) for update;
  perform 1 from public.contests where id = candidate.contest_id for update;
  if exists (select 1 from public.candidates where id = candidate.id and contest_id = candidate.contest_id
    and nomination_id is null) then return candidate.id; end if;
  return buttervote_private.admit_candidate(candidate, p_character_id, p_proposal, p_avatar_path);
end;
$$;

create or replace function public.rebind_tournament_entry(p_event_id uuid, p_entry_id uuid, p_character_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.tournaments where id = p_event_id for update;
  update public.tournament_entries set character_id = p_character_id
  where id = p_entry_id and tournament_id = p_event_id;
  if not found then raise exception '找不到本届参赛记录。'; end if;
end;
$$;

-- The current stage generators still use the root candidate as their upsert key.
-- Carry the recorded screening entry through those generators until stage generation is replaced.
create or replace function buttervote_private.use_admitted_root_candidate()
returns trigger language plpgsql set search_path = '' as $$
declare
  admitted public.tournament_entries;
begin
  if new.status = 'preliminary' and new.character_id is null then
    select e.* into admitted
    from public.candidates c join public.tournament_entries e on e.id = c.tournament_entry_id
    where c.id = new.source_candidate_id and e.tournament_id = new.tournament_id;
    if found then
      new.root_candidate_id := admitted.root_candidate_id;
      new.character_id := admitted.character_id;
    end if;
  end if;
  return new;
end;
$$;

create or replace function buttervote_private.bind_current_entry_candidate()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.character_id is not null and new.current_candidate_id <> new.root_candidate_id then
    update public.candidates set tournament_entry_id = new.id
    where id = new.current_candidate_id and tournament_entry_id is null and direct_character_id is null;
  end if;
  return null;
end;
$$;

create trigger use_admitted_root_candidate before insert on public.tournament_entries
for each row execute function buttervote_private.use_admitted_root_candidate();
create trigger bind_current_entry_candidate after insert or update of current_candidate_id on public.tournament_entries
for each row execute function buttervote_private.bind_current_entry_candidate();

create or replace function public.inherit_candidates_atomic(
  p_target_contest_id uuid, p_source_contest_id uuid, p_source_candidate_ids uuid[]
)
returns int language plpgsql set search_path = '' as $$
declare
  source public.candidates;
  candidate public.candidates;
  target_group uuid;
  inherited_character uuid;
  ids uuid[] := array(select distinct unnest(p_source_candidate_ids));
  added int := 0;
begin
  perform 1 from public.tournaments where id in (
    buttervote_private.formal_tournament(p_target_contest_id),
    buttervote_private.formal_tournament(p_source_contest_id)
  ) order by id for update;
  perform 1 from public.contests where id in (p_target_contest_id, p_source_contest_id) order by id for update;
  select group_id into target_group from public.contests where id = p_target_contest_id and archived_at is null;
  if target_group is null or p_target_contest_id = p_source_contest_id or not exists (
    select 1 from public.contests where id = p_source_contest_id and group_id = target_group and archived_at is null
  ) then raise exception '来源和目标必须是同一活动组下不同的有效投票。'; end if;
  if (select count(*) from public.candidates where contest_id = p_source_contest_id
      and id = any(ids) and is_active) <> cardinality(ids) then
    raise exception '包含不存在或不可继承的来源候选项。';
  end if;
  for source in select c.* from public.candidates c where c.contest_id = p_source_contest_id
    and c.id = any(ids) and c.is_active order by c.created_at, c.id
  loop
    if exists (select 1 from public.candidates where contest_id = p_target_contest_id
      and inherited_from_candidate_id = source.id) then continue; end if;
    inherited_character := coalesce(source.direct_character_id, (
      select e.character_id from public.tournament_entries e where e.id = source.tournament_entry_id
    ));
    candidate := source;
    candidate.id := gen_random_uuid();
    candidate.contest_id := p_target_contest_id;
    candidate.inherited_from_candidate_id := source.id;
    insert into public.nominations (contest_id, name, description, status, image_path, image_width, image_height,
      image_size, nominator_display_name, nominator_note, selected_character_id)
    values (p_target_contest_id, source.name, source.description, 'approved', source.image_path,
      source.image_width, source.image_height, source.image_size, source.nominator_display_name, source.nominator_note,
      inherited_character) returning id into candidate.nomination_id;
    perform buttervote_private.admit_candidate(candidate, inherited_character, null, null);
    added := added + 1;
  end loop;
  return added;
end;
$$;

alter function public.archive_contest_atomic(uuid, uuid) set schema buttervote_private;
create or replace function public.archive_contest_atomic(p_contest_id uuid, p_archived_by uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  event_id uuid := buttervote_private.formal_tournament(p_contest_id);
begin
  if event_id is not null then
    raise exception '正式场次请在赛制工具中管理；已结算场次保留赛程来源。';
  end if;
  return buttervote_private.archive_contest_atomic(p_contest_id, p_archived_by);
end;
$$;
revoke all on function public.archive_contest_atomic(uuid, uuid) from public, anon, authenticated;
grant execute on function public.archive_contest_atomic(uuid, uuid) to service_role;

create or replace function buttervote_private.guard_nomination_admission()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'pending') then raise exception '请通过正式录取入口审核。'; end if;
  elsif new.id <> old.id or new.contest_id <> old.contest_id
    or new.submitter_id is distinct from old.submitter_id
    or (old.status = 'approved' and (new.selected_character_id is distinct from old.selected_character_id
      or new.proposed_character is distinct from old.proposed_character))
    or (new.status is distinct from old.status and (new.status = 'approved' or old.status = 'approved')) then
    raise exception '提名身份与录取状态由审核流程维护。';
  end if;
  return new;
end;
$$;

create trigger guard_nomination_admission before insert or update on public.nominations
for each row execute function buttervote_private.guard_nomination_admission();

alter policy "Users can update own pending nominations" on public.nominations
  using ((select auth.uid()) = submitter_id and status in ('draft', 'pending', 'rejected'))
  with check ((select auth.uid()) = submitter_id and status in ('draft', 'pending', 'rejected'));

revoke insert, update on public.candidates from authenticated;
grant update (name, description, image_path, image_width, image_height, image_size,
  nominator_display_name, nominator_note, is_active, deleted_at) on public.candidates to authenticated;
revoke insert, update, delete on public.tournament_entries from authenticated;

revoke all on function buttervote_private.formal_tournament(uuid),
  buttervote_private.admit_candidate(public.candidates, uuid, jsonb, text),
  buttervote_private.guard_nomination_admission(), buttervote_private.use_admitted_root_candidate(),
  buttervote_private.bind_current_entry_candidate() from public, anon, authenticated;
grant execute on function buttervote_private.formal_tournament(uuid),
  buttervote_private.admit_candidate(public.candidates, uuid, jsonb, text) to service_role;
revoke execute on function public.review_nominations_atomic(uuid[], text) from service_role;
revoke all on function public.create_tournament_and_screening(text, uuid, int, boolean, uuid),
  public.admit_nominations(jsonb, text, text), public.admit_manual_candidate(jsonb, uuid, jsonb, text),
  public.rebind_tournament_entry(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_tournament_and_screening(text, uuid, int, boolean, uuid),
  public.admit_nominations(jsonb, text, text), public.admit_manual_candidate(jsonb, uuid, jsonb, text),
  public.rebind_tournament_entry(uuid, uuid, uuid) to service_role;
notify pgrst, 'reload schema';
