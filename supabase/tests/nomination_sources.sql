begin;

create temporary table nomination_source_fixture (
  id integer primary key,
  status text not null,
  selected_character_id uuid,
  proposed_character jsonb
);

create trigger require_nomination_sources
before insert or update of status, selected_character_id, proposed_character on nomination_source_fixture
for each row execute function buttervote_private.require_nomination_sources();

insert into nomination_source_fixture values (1, 'pending', null, null);
grant select, insert, update on nomination_source_fixture to authenticated;
set local role authenticated;

do $$
begin
  insert into nomination_source_fixture values
    (2, 'draft', null, null),
    (3, 'pending', gen_random_uuid(), null),
    (4, 'pending', null, '{"refs":[{"provider":"vndb","external_id":"c42"}]}');

  begin
    insert into nomination_source_fixture values (5, 'pending', null, null);
    raise exception 'Expected a source-less submission to fail';
  exception when raise_exception then
    if sqlerrm not like '新角色至少需要填写一个%外部来源。' then raise; end if;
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
  if (select count(*) from nomination_source_fixture where status = 'pending') <> 4 then
    raise exception 'Existing records and valid submissions should be retained';
  end if;
end;
$$;

reset role;
rollback;
