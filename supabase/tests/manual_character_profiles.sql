begin;

do $$
declare
  created_id uuid := gen_random_uuid();
  conflicting_id uuid := gen_random_uuid();
  label text := 'Manual fixture ' || created_id;
  work_data jsonb := '{"works":[{"name":"Fixture work"}],"voice_actors":[]}';
  bangumi_id text := '8' || translate(created_id::text, '-abcdef', '0123456');
  refs jsonb := jsonb_build_array(jsonb_build_object('provider', 'bangumi', 'external_id', bangumi_id));
  revision timestamptz;
  avatar text := 'characters/' || created_id || '/' || gen_random_uuid() || '/image.jpg';
begin
  if has_function_privilege('anon', 'public.create_character_profile(uuid,text,text,text[],jsonb,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.create_character_profile(uuid,text,text,text[],jsonb,jsonb,text)', 'EXECUTE') then
    raise exception 'Manual Character creation is restricted to the service role';
  end if;

  execute 'set local role service_role';
  if public.create_character_profile(created_id, label, null, array['Alias ' || label], work_data, refs, avatar) <> created_id then
    raise exception 'Manual creation returned an unexpected ID';
  end if;
  if not exists (select 1 from public.character_external_refs r where r.character_id = created_id
      and r.provider = 'bangumi' and r.external_id = bangumi_id)
    or not exists (select 1 from public.search_character_directory('Alias ' || label, 'Fixture work') where id = created_id)
    or not exists (select 1 from public.characters where id = created_id and avatar_path = avatar) then
    raise exception 'Creating a manual Character should store the avatar, references and immediately index the record';
  end if;

  begin
    perform public.create_character_profile(conflicting_id, 'Conflict', null, '{}', work_data, refs);
    raise exception 'Expected an external reference conflict';
  exception when unique_violation then
    if exists (select 1 from public.characters where id = conflicting_id) then
      raise exception 'External reference conflicts must roll back Character creation';
    end if;
  end;

  select updated_at into strict revision from public.characters where id = created_id;
  perform public.update_character_profile(created_id, revision, label || ' edited', null, '{}', null, work_data, '[]');
  perform public.create_character_profile(created_id, label, null, '{}', work_data, refs);
  if not exists (select 1 from public.characters where id = created_id and name_zh = label || ' edited')
    or exists (select 1 from public.character_external_refs where character_id = created_id) then
    raise exception 'A retried creation should preserve later edits';
  end if;

  -- Standalone admin profiles may be incomplete with respect to external sources.
  perform public.create_character_profile(conflicting_id, label || ' independent', null, '{}', work_data, '[]');
  if not exists (select 1 from public.characters where id = conflicting_id) then
    raise exception 'A manually created profile may omit external sources';
  end if;
  execute 'reset role';
end;
$$;

rollback;
