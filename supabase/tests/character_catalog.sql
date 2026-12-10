-- Run on local Supabase after the Character identity and catalog migrations.
begin;

create function pg_temp.expect_rejection(statement text, expected_state text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate <> expected_state then
      raise;
    end if;
    return;
  end;
  raise exception 'Expected SQLSTATE %', expected_state;
end;
$$;

do $$
declare
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  poll_id uuid := gen_random_uuid();
  root_id uuid := gen_random_uuid();
  old_candidate_id uuid := gen_random_uuid();
  entry_id uuid := gen_random_uuid();
  old_revision timestamptz := '2025-01-01T00:00:00Z';
  fixture text := 'catalog-' || first_id::text;
  work_data jsonb := '{"works":[{"name":"Fixture","vndb_id":"v1"}],"voice_actors":[]}';
  bangumi_id text := '9' || translate(first_id::text, '-abcdef', '0123456');
begin
  insert into public.characters (id, name_zh, name_original, name_variants, metadata, updated_at)
  values
    (first_id, fixture, fixture || '_original', array[fixture || '%alias'], work_data, old_revision),
    (second_id, '!' || fixture, 'original', array[fixture || 'xalias'], work_data, old_revision);

  if (select id from public.search_character_catalog(fixture) limit 1) is distinct from first_id
    or (select id from public.search_character_catalog(fixture || '%alias')) is distinct from first_id
    or exists (select 1 from public.search_character_catalog(fixture || '|' || fixture || '_original'))
  then
    raise exception 'Catalog match ordering, wildcard escaping or name boundaries are incorrect';
  end if;

  perform pg_temp.expect_rejection(
    format('insert into public.characters(name_zh, metadata) values (%L, %L)', 'Invalid', '{"works":[],"voice_actors":[]}'),
    '23514'
  );
  insert into public.character_external_refs (character_id, provider, external_id)
  values (first_id, 'bangumi', bangumi_id), (first_id, 'bangumi', bangumi_id || '1'),
    (first_id, 'anilist', bangumi_id), (first_id, 'vndb', 'c' || bangumi_id);
  perform pg_temp.expect_rejection(format(
    'insert into public.character_external_refs values (%L, %L, %L)',
    'bangumi', bangumi_id, second_id
  ), '23505');
  perform pg_temp.expect_rejection(format(
    'insert into public.character_external_refs values (%L, %L, %L)',
    'vndb', 'c' || bangumi_id || '1', first_id
  ), '23505');
  perform pg_temp.expect_rejection(format(
    'select public.update_character_profile(%L, %L, %L, null, %L, null, %L, null)',
    first_id, old_revision, fixture, '{}', work_data
  ), '22023');
  perform pg_temp.expect_rejection(format(
    'select public.update_character_profile(%L, %L, %L, null, %L, null, %L, %L)',
    second_id, old_revision, 'Conflicting name change', '{}', work_data,
    jsonb_build_array(jsonb_build_object('provider', 'bangumi', 'external_id', bangumi_id))
  ), '23505');
  if (select name_zh from public.characters where id = second_id) <> '!' || fixture then
    raise exception 'A conflicting reference must roll back the profile update';
  end if;
  perform public.update_character_profile(second_id, old_revision, fixture || ' edited', null, '{}', null, work_data, '[]');
  perform pg_temp.expect_rejection(format(
    'select public.update_character_profile(%L, %L, %L, null, %L, null, %L, %L)',
    second_id, old_revision, 'Stale name change', '{}', work_data, '[]'
  ), 'P0002');
  if not exists (select 1 from public.search_character_catalog(fixture || ' edited') where id = second_id) then
    raise exception 'Catalog index text did not reflect the edited profile';
  end if;

  insert into public.tournaments (id, name) values (event_id, fixture);
  insert into public.contests (id, title, status, vote_type) values (poll_id, fixture, 'draft', 'multiple');
  insert into public.candidates (id, contest_id, name)
  values (root_id, poll_id, fixture), (old_candidate_id, poll_id, fixture || ' legacy');
  insert into public.nominations (contest_id, name) values (poll_id, fixture);
  insert into public.tournament_entries (id, tournament_id, root_candidate_id, character_id)
  values (entry_id, event_id, root_id, first_id);
  update public.candidates set tournament_entry_id = entry_id where id = root_id;
  perform pg_temp.expect_rejection(format(
    'update public.candidates set direct_character_id = %L where id = %L', first_id, root_id
  ), '23514');
  perform pg_temp.expect_rejection(format(
    'insert into public.tournament_entries (tournament_id, root_candidate_id, character_id) values (%L, %L, %L)',
    event_id, old_candidate_id, first_id
  ), '23505');
  perform pg_temp.expect_rejection(format(
    'update public.candidates set tournament_entry_id = %L where id = %L', entry_id, old_candidate_id
  ), '23505');

  if has_table_privilege('authenticated', 'public.characters', 'INSERT')
    or has_function_privilege('anon', 'public.search_character_catalog(text,int)', 'EXECUTE')
  then
    raise exception 'Catalog is accessible outside the authorized server paths';
  end if;
end;
$$;

rollback;
