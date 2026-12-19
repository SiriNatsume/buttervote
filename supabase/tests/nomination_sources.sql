begin;

create temporary table nomination_source_fixture (
  id integer primary key,
  contest_id uuid not null,
  status text not null,
  selected_character_id uuid,
  proposed_character jsonb
);

create temporary table nomination_policy_fixture (formal uuid, optional uuid, required uuid, sourced uuid, unsourced uuid);

do $$
declare
  event jsonb := public.create_tournament_and_screening('Formal source fixture', null, 4, false, null);
  plain uuid := gen_random_uuid();
  required_contest uuid := gen_random_uuid();
  sourced uuid := gen_random_uuid();
  unsourced uuid := gen_random_uuid();
  label text := 'Source fixture ' || sourced;
  candidate_id uuid := gen_random_uuid();
begin
  insert into public.contests(id, title, require_linked_character) values
    (plain, 'Plain option fixture', false), (required_contest, 'Strict option fixture', true);
  insert into public.characters(id, name_zh, metadata) values
    (sourced, label, '{"works":[{"name":"Work"}],"voice_actors":[]}'),
    (unsourced, label, '{"works":[{"name":"Work"}],"voice_actors":[]}');
  insert into public.character_external_refs(character_id, provider, external_id)
  values (sourced, 'bangumi', '9' || translate(sourced::text, '-abcdef', '0123456'));
  insert into nomination_policy_fixture values ((event->>'contestId')::uuid, plain, required_contest, sourced, unsourced);
  if (select id from public.search_sourced_characters(label)) is distinct from sourced then
    raise exception 'Only sourced profiles should be offered for required activities';
  end if;
  perform public.admit_manual_candidate(jsonb_build_object('id', candidate_id, 'contest_id', plain, 'name', 'Tea'), null, null);
  if not exists (select 1 from public.candidates where id = candidate_id and direct_character_id is null
    and tournament_entry_id is null) then raise exception 'A plain candidate should have no character association'; end if;
  begin
    perform public.admit_manual_candidate(jsonb_build_object('id', gen_random_uuid(), 'contest_id', required_contest, 'name', 'Tea'), unsourced, null);
    raise exception 'Expected a source-less profile to fail candidate admission';
  exception when raise_exception then
    if sqlerrm not like '请选择已有外部来源%' then raise; end if;
  end;
  candidate_id := gen_random_uuid();
  perform public.admit_manual_candidate(jsonb_build_object('id', candidate_id, 'contest_id', required_contest, 'name', 'Sourced'), sourced, null);
  if not exists (select 1 from public.candidates where id = candidate_id and direct_character_id = sourced
    and tournament_entry_id is null) then raise exception 'Standalone admission must reuse the existing profile directly'; end if;
end;
$$;

create trigger require_nomination_sources
before insert or update of status, selected_character_id, proposed_character on nomination_source_fixture
for each row execute function buttervote_private.require_nomination_sources();

insert into nomination_source_fixture select 1, formal, 'pending', null, null from nomination_policy_fixture;
grant select, insert, update on nomination_source_fixture to authenticated;
grant select on nomination_policy_fixture to authenticated;
set local role authenticated;

do $$
declare
  fixture nomination_policy_fixture;
begin
  select * into strict fixture from nomination_policy_fixture;
  insert into nomination_source_fixture values
    (2, fixture.formal, 'draft', null, null),
    (3, fixture.formal, 'pending', gen_random_uuid(), null),
    (4, fixture.formal, 'pending', null, '{"refs":[{"provider":"vndb","external_id":"c42"}]}'),
    (6, fixture.optional, 'pending', null, null),
    (7, fixture.required, 'pending', fixture.sourced, null);

  begin
    insert into nomination_source_fixture values (5, fixture.formal, 'pending', null, null);
    raise exception 'Expected a source-less submission to fail';
  exception when raise_exception then
    if sqlerrm not like '新角色至少需要填写一个%外部来源。' then raise; end if;
  end;
  begin
    insert into nomination_source_fixture values (8, fixture.required, 'pending', fixture.unsourced, null);
    raise exception 'Expected the required contest to reject an unsourced profile';
  exception when raise_exception then
    if sqlerrm not like '请选择已有外部来源%' then raise; end if;
  end;
  begin
    insert into nomination_source_fixture values (9, fixture.optional, 'pending', null, '{"refs":[]}');
    raise exception 'Expected the optional contest to reject new profile proposals';
  exception when raise_exception then
    if sqlerrm not like '独立活动只能关联%' then raise; end if;
  end;
  begin
    update nomination_source_fixture set status = 'pending',
      proposed_character = '{"refs":[{"provider":"vndb","external_id":"v42"}]}' where id = 2;
    raise exception 'Expected a work ID to fail when resubmitting';
  exception when raise_exception then
    if sqlerrm not like '新角色至少需要填写一个%外部来源。' then raise; end if;
  end;
  begin
    update nomination_source_fixture set proposed_character = '{"refs":[]}' where id = 4;
    raise exception 'Expected removal of a sole source to fail';
  exception when raise_exception then
    if sqlerrm not like '新角色至少需要填写一个%外部来源。' then raise; end if;
  end;
  update nomination_source_fixture set status = 'pending',
    proposed_character = '{"refs":[{"provider":"bangumi","external_id":"42"}]}' where id = 2;
  if (select count(*) from nomination_source_fixture where status = 'pending') <> 6 then
    raise exception 'Existing records and valid submissions should be retained';
  end if;
end;
$$;

reset role;
rollback;
