begin;

do $$
declare
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  third_id uuid := gen_random_uuid();
  fixture text := 'directory-' || first_id;
  shared_work text := fixture || ' Shared work';
  literal_work text := fixture || ' %_' || chr(92) || ' works';
  long_list_work text := fixture || ' Grouped work';
  page_counts integer[];
  directory_page jsonb;
  ordered_ids uuid[];
  expected_ids uuid[];
begin
  insert into public.characters(id, name_zh, name_original, name_variants, metadata) values
    (first_id, fixture, fixture || ' Original', array['别名 ' || fixture], jsonb_build_object(
      'works', jsonb_build_array(jsonb_build_object('name', shared_work), jsonb_build_object('name', literal_work)),
      'voice_actors', '[]'::jsonb, 'description', 'Fixture biography')),
    (second_id, '!' || fixture, null, '{}', jsonb_build_object(
      'works', jsonb_build_array(jsonb_build_object('name', shared_work || ' sequel')),
      'voice_actors', '[]'::jsonb)),
    (third_id, 'Unrelated', null, '{}', jsonb_build_object(
      'works', jsonb_build_array(jsonb_build_object('name', fixture || ' ZX' || chr(92) || ' works')),
      'voice_actors', jsonb_build_array(jsonb_build_object('name', shared_work))));
  insert into public.characters(name_zh, metadata)
  select fixture || ' Homonym', jsonb_build_object(
    'works', jsonb_build_array(jsonb_build_object('name', long_list_work)), 'voice_actors', '[]'::jsonb
  )
  from generate_series(1, 24);
  select array_agg(id order by id) into expected_ids from public.characters where name_zh = fixture || ' Homonym';

  execute 'set local role anon';
  if (select id from public.search_character_directory('别名 ' || fixture, '') limit 1) is distinct from first_id
    or (select id from public.search_character_directory(upper(fixture || ' Original'), '') limit 1) is distinct from first_id
    or (select id from public.search_character_directory(fixture, '') limit 1) is distinct from first_id then
    raise exception 'Character directory must search aliases, original names and Chinese names in match order';
  end if;
  if (select count(*) from public.search_character_directory('', shared_work)) <> 2
    or (select id from public.search_character_directory('', shared_work) limit 1) is distinct from first_id
    or (select id from public.search_character_directory('!' || fixture, shared_work)) is distinct from second_id
    or exists (select 1 from public.search_character_directory('!' || fixture, literal_work)) then
    raise exception 'Work matching and combined filters must use only matching works and characters';
  end if;
  if (select id from public.search_character_directory('', literal_work)) is distinct from first_id
    or exists (select 1 from public.search_character_directory('', shared_work || '|' || literal_work))
    or exists (select 1 from public.search_character_directory(repeat('x', 101), '')) then
    raise exception 'Literal wildcards, field boundaries and query lengths must be enforced';
  end if;
  if exists (
    select 1 from public.search_character_directory(fixture, '') c where to_jsonb(c)
      ?| array['metadata', 'description', 'voice_actors', 'search_text', 'created_at', 'updated_at']
  ) or has_table_privilege('anon', 'public.characters', 'SELECT')
    or has_function_privilege('anon', 'public.search_character_catalog(text,integer)', 'EXECUTE') then
    raise exception 'The directory must return only public summary fields';
  end if;

  select array[
    (select count(*) from public.search_character_directory('', long_list_work, 1)),
    (select count(*) from public.search_character_directory('', long_list_work, 2)),
    (select count(*) from public.search_character_directory('', long_list_work, 3))
  ] into page_counts;
  if page_counts <> array[21, 4, 0] or exists (
    select 1
    from (select id from public.search_character_directory('', long_list_work, 1) limit 20) first_page
    join public.search_character_directory('', long_list_work, 2) second_page using (id)
  ) then
    raise exception 'Pagination must preserve stable ordering for homonyms';
  end if;

  directory_page := public.list_character_directory_page(fixture, long_list_work, 1);
  select array_agg((item->>'id')::uuid order by position) into ordered_ids
  from jsonb_array_elements(directory_page->'items') with ordinality as result(item, position);
  if ordered_ids is distinct from expected_ids[1:20]
    or directory_page->>'totalCount' <> '24' or directory_page->>'totalPages' <> '2'
    or exists (select 1 from jsonb_array_elements(directory_page->'items') item where item ? 'metadata') then
    raise exception 'Directory pages must return public summaries in ID order with the full matching count';
  end if;
  directory_page := public.list_character_directory_page(fixture, long_list_work, 5000);
  select array_agg((item->>'id')::uuid order by position) into ordered_ids
  from jsonb_array_elements(directory_page->'items') with ordinality as result(item, position);
  if directory_page->>'page' <> '2' or ordered_ids is distinct from expected_ids[21:24] then
    raise exception 'Out-of-range directory pages must return the last available page';
  end if;

  directory_page := public.search_characters('  ' || upper(fixture) || '  ');
  if directory_page->>'totalCount' <> '27' or directory_page->>'totalPages' <> '2'
    or jsonb_array_length(directory_page->'items') <> 20
    or exists (select 1 from jsonb_array_elements(directory_page->'items') item
      where item ?| array['metadata', 'description', 'voice_actors', 'search_text']) then
    raise exception 'Unified search must match names or works without duplicating profiles or exposing private fields';
  end if;
  select array_agg((item->>'id')::uuid order by position) into ordered_ids
  from jsonb_array_elements(public.search_characters(long_list_work)->'items') with ordinality as result(item, position);
  if ordered_ids is distinct from expected_ids[1:20] then
    raise exception 'Unified search must preserve ID ordering';
  end if;
  directory_page := public.search_characters(long_list_work, 5000);
  select array_agg((item->>'id')::uuid order by position) into ordered_ids
  from jsonb_array_elements(directory_page->'items') with ordinality as result(item, position);
  if directory_page->>'page' <> '2' or directory_page->>'totalCount' <> '24'
    or ordered_ids is distinct from expected_ids[21:24] then
    raise exception 'Unified search must paginate all matches and clamp the requested page';
  end if;
  if public.search_characters(shared_work)->>'totalCount' <> '2'
    or public.search_characters('别名 ' || fixture)->'items'->0->>'id' is distinct from first_id::text
    or public.search_characters(upper(fixture || ' Original'))->'items'->0->>'id' is distinct from first_id::text
    or public.search_characters(literal_work)->'items'->0->>'id' is distinct from first_id::text
    or public.search_characters(' Shared work|' || fixture)->>'totalCount' <> '0'
    or public.search_characters('|' || '别名 ' || fixture)->>'totalCount' <> '0'
    or public.search_characters(repeat('x', 101))->>'totalCount' <> '0'
    or public.search_characters('', -1)->>'page' <> '1'
    or (public.search_characters('')->>'totalCount')::integer < 27 then
    raise exception 'Unified search must match individual names and works, escape wildcards and validate search text';
  end if;
  execute 'reset role';

  execute 'set local role service_role';
  if (select id from public.search_character_catalog('别名 ' || fixture)) is distinct from first_id
    or not exists (select 1 from public.search_character_catalog('别名 ' || fixture) c
      where c.metadata->>'description' = 'Fixture biography') then
    raise exception 'Nomination catalog must preserve its existing name search and metadata contract';
  end if;
  update public.characters set metadata = jsonb_set(metadata, '{works,1,name}', to_jsonb(fixture || ' New work'))
  where id = first_id;
  execute 'reset role';

  execute 'set local role anon';
  if (select id from public.search_character_directory('', fixture || ' New work')) is distinct from first_id
    or exists (select 1 from public.search_character_directory('', literal_work))
    or public.search_characters(fixture || ' New work')->'items'->0->>'id' is distinct from first_id::text
    or public.search_characters(literal_work)->>'totalCount' <> '0' then
    raise exception 'Work edits must be reflected in the public search';
  end if;
  execute 'reset role';
end;
$$;

rollback;
