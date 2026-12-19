alter table public.contests add column require_linked_character boolean not null default false;

create function buttervote_private.contest_character_policy(p_contest_id uuid)
returns text language sql stable set search_path = '' as $$
  select case when exists (select 1 from public.tournament_stages s where s.contest_id = c.id)
    or exists (select 1 from public.tournament_matches m where m.contest_id = c.id) then 'formal'
    when c.require_linked_character then 'required' else 'optional' end
  from public.contests c where c.id = p_contest_id;
$$;

create function public.get_contest_character_policies(p_ids uuid[])
returns table(contest_id uuid, policy text) language sql stable set search_path = '' as $$
  select distinct id, buttervote_private.contest_character_policy(id) from unnest(p_ids) ids(id);
$$;

create function buttervote_private.has_character_sources(p_character_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from public.character_external_refs where character_id = p_character_id);
$$;

create function public.search_sourced_characters(p_query text, p_page integer default 1)
returns table(id uuid, name_zh text, name_original text, name_variants text[], avatar_path text, metadata jsonb)
language sql stable set search_path = '' as $$
  with term as (select btrim(coalesce(p_query, '')) as name),
  pattern as (select name, buttervote_private.escape_character_search_term(name) as escaped from term)
  select c.id, c.name_zh, c.name_original, c.name_variants, c.avatar_path, c.metadata
  from public.characters c cross join pattern p
  cross join lateral (select buttervote_private.character_search_rank(
    array[c.name_zh, c.name_original] || c.name_variants, p.name, p.escaped) as rank) match
  where char_length(p.name) between 1 and 100 and c.search_text ilike '%' || p.escaped || '%'
    and match.rank is not null and buttervote_private.has_character_sources(c.id)
  order by match.rank, c.name_zh, c.id
  offset ((least(greatest(coalesce(p_page, 1), 1), 1000) - 1) * 20) limit 21;
$$;

revoke all on function buttervote_private.contest_character_policy(uuid), buttervote_private.has_character_sources(uuid),
  public.get_contest_character_policies(uuid[]), public.search_sourced_characters(text, integer) from public, anon, authenticated;
grant execute on function buttervote_private.contest_character_policy(uuid), buttervote_private.has_character_sources(uuid),
  public.get_contest_character_policies(uuid[]), public.search_sourced_characters(text, integer) to service_role;

create or replace function buttervote_private.require_nomination_sources()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  policy text;
begin
  if current_setting('role', true) <> 'authenticated' or new.status <> 'pending' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'pending' and old.contest_id = new.contest_id
    and old.selected_character_id is not distinct from new.selected_character_id
    and old.proposed_character is not distinct from new.proposed_character then
    return new;
  end if;

  policy := buttervote_private.contest_character_policy(new.contest_id);
  if policy = 'required' and not buttervote_private.has_character_sources(new.selected_character_id) then
    raise exception '请选择已有外部来源的本站角色。';
  end if;
  if policy <> 'formal' then
    if new.proposed_character is not null then raise exception '独立活动只能关联已有本站角色。'; end if;
    return new;
  end if;
  if new.selected_character_id is not null then return new; end if;

  if jsonb_typeof(new.proposed_character->'refs') is distinct from 'array' then
    raise exception '新角色至少需要填写一个外部来源。';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(new.proposed_character->'refs') as refs(ref)
    where jsonb_typeof(ref->'external_id') = 'string' and (
      (ref->>'provider' in ('bangumi', 'anilist') and ref->>'external_id' ~ '^[1-9][0-9]*$')
      or (ref->>'provider' = 'vndb' and ref->>'external_id' ~ '^c[1-9][0-9]*$')
    )
  ) then
    raise exception '新角色至少需要填写一个有效的外部来源。';
  end if;
  return new;
end;
$$;


drop trigger require_nomination_sources on public.nominations;
create trigger require_nomination_sources
before insert or update of contest_id, status, proposed_character, selected_character_id on public.nominations
for each row execute function buttervote_private.require_nomination_sources();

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

  if event_id is not null then
    select array_agg(distinct current_ref.character_id) into matched
    from public.character_external_refs current_ref
    join jsonb_to_recordset(refs) as ref(provider text, external_id text)
      on ref.provider = current_ref.provider and ref.external_id = current_ref.external_id;
    if cardinality(matched) > 1 or (character is not null and matched[1] <> character) then
      raise exception '外部条目指向不同的本站角色，请核实后重试。';
    end if;
    character := coalesce(character, matched[1]);
  elsif poll.require_linked_character and not buttervote_private.has_character_sources(character) then
    raise exception '请选择已有外部来源的本站角色。';
  end if;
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

notify pgrst, 'reload schema';
