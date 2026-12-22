begin;

do $$
declare
  fixture uuid := gen_random_uuid();
  legacy jsonb := '{"works":[{"name":"First"},{"name":"Second"},{"name":"Third"}],"voice_actors":[]}';
  configured jsonb := '{"works":[{"name":"First","display_order":null},{"name":"Second","display_order":2},{"name":"UniqueHiddenWorkFixture"}],"custom_display_works":[{"name":"UniqueCustomWorkFixture","display_order":1}],"voice_actors":[]}';
  found jsonb;
begin
  insert into public.characters(id, name_zh, metadata) values (fixture, 'Display work fixture', legacy);
  if (select metadata from public.characters where id = fixture) is distinct from legacy then
    raise exception 'Legacy metadata was changed';
  end if;
  if buttervote_private.character_display_work_names(legacy) is distinct from array['First','Second'] then
    raise exception 'Legacy fallback failed';
  end if;
  update public.characters set metadata = configured where id = fixture;
  if buttervote_private.character_display_work_names(configured) is distinct from array['UniqueCustomWorkFixture','Second'] then
    raise exception 'Mixed work order failed';
  end if;
  found := public.search_characters('UniqueHiddenWorkFixture', 1);
  if found->'items'->0->>'id' is distinct from fixture::text
    or found->'items'->0->'work_names' is distinct from '["UniqueCustomWorkFixture","Second"]'::jsonb then
    raise exception 'Search must match associated works and project only display works';
  end if;
  found := public.search_characters('UniqueCustomWorkFixture', 1);
  if found->'items'->0->>'id' is distinct from fixture::text then
    raise exception 'Search must also match custom works';
  end if;
  begin
    update public.characters
      set metadata = jsonb_set(configured, '{custom_display_works,0,display_order}', '2')
      where id = fixture;
    raise exception 'Duplicate display order was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.characters set metadata = configured - 'works' || '{"works":[{"name":"Unselected"}]}'::jsonb
      where id = fixture;
    -- One custom work at position 1 is valid. Check the newly selected work cannot leave a gap.
    update public.characters set metadata = jsonb_set(configured, '{custom_display_works}', '[]') where id = fixture;
    raise exception 'Discontinuous display order was accepted';
  exception when check_violation then null;
  end;
end;
$$;

rollback;
