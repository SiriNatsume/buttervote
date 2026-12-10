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
        'voice_actors', coalesce(p_proposal->'voice_actors', '[]'::jsonb), 'description', p_candidate.description));
      if not buttervote_private.valid_character_metadata(metadata) then
        raise exception '新角色需要至少一个已确认的所属作品。';
      end if;
      character := p_candidate.id;
      insert into public.characters(id, name_zh, name_original, name_variants, avatar_path, metadata)
      values (character, coalesce(nullif(p_proposal->>'name_zh', ''), p_candidate.name),
        nullif(p_proposal->>'name_original', ''),
        array(select jsonb_array_elements_text(coalesce(p_proposal->'name_variants', '[]'::jsonb))),
        p_avatar_path, metadata);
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

create function public.create_character_profile(
  p_id uuid, p_name_zh text, p_name_original text, p_name_variants text[],
  p_metadata jsonb, p_external_refs jsonb, p_avatar_path text
) returns uuid language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(p_external_refs) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Character references must be an array';
  end if;

  insert into public.characters(id, name_zh, name_original, name_variants, metadata, avatar_path)
  values (p_id, p_name_zh, p_name_original, p_name_variants, p_metadata, p_avatar_path)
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

revoke all on function public.create_character_profile(uuid, text, text, text[], jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.create_character_profile(uuid, text, text, text[], jsonb, jsonb, text) to service_role;

create or replace function public.create_character_profile(
  p_id uuid, p_name_zh text, p_name_original text, p_name_variants text[],
  p_metadata jsonb, p_external_refs jsonb
) returns uuid language sql set search_path = '' as $$
  select public.create_character_profile(p_id, p_name_zh, p_name_original, p_name_variants,
    p_metadata, p_external_refs, null);
$$;

notify pgrst, 'reload schema';
