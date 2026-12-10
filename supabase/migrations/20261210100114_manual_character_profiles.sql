create function public.create_character_profile(
  p_id uuid, p_name_zh text, p_name_original text, p_name_variants text[],
  p_metadata jsonb, p_external_refs jsonb
) returns uuid language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(p_external_refs) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Character references must be an array';
  end if;

  insert into public.characters(id, name_zh, name_original, name_variants, metadata)
  values (p_id, p_name_zh, p_name_original, p_name_variants, p_metadata)
  on conflict (id) do nothing;
  if not found then
    -- A retried form must not overwrite a profile that was already saved.
    return p_id;
  end if;

  insert into public.character_external_refs(character_id, provider, external_id)
  select distinct p_id, ref.provider, ref.external_id
  from jsonb_to_recordset(p_external_refs) as ref(provider text, external_id text)
  order by ref.provider, ref.external_id;

  return p_id;
end;
$$;

revoke all on function public.create_character_profile(uuid, text, text, text[], jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_character_profile(uuid, text, text, text[], jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
