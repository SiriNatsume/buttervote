create or replace function public.save_result(
  p_result_id uuid, p_revision integer, p_title text, p_event_date date, p_page_id uuid, p_placements jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  board public.results;
  new_revision integer;
begin
  select * into board from public.results where id = p_result_id for update;
  if not found then raise exception '榜单不存在。'; end if;
  if board.revision is distinct from p_revision then
    raise exception '榜单已被更新，请刷新后重试。';
  end if;
  if jsonb_typeof(p_placements) is distinct from 'array' then
    raise exception '名次明细格式不正确。';
  end if;
  if exists (
    select 1 from jsonb_populate_recordset(null::public.result_placements, p_placements) p
    where (p.character_id is not null) <> (board.tournament_id is null)
       or (p.tournament_entry_id is not null) <> (board.tournament_id is not null)
  ) then
    raise exception '名次明细须关联本届参赛者，历史榜单须直接关联角色。';
  end if;
  if (select count(*) <> count(distinct coalesce(p.tournament_entry_id, p.character_id))
      from jsonb_populate_recordset(null::public.result_placements, p_placements) p) then
    raise exception '同一角色只能占一条名次。';
  end if;

  if board.tournament_id is null then
    delete from public.result_placements old where old.result_id = board.id and not exists (
      select 1 from jsonb_populate_recordset(null::public.result_placements, p_placements) p
      where p.character_id = old.character_id
    );
    insert into public.result_placements(result_id, character_id, rank_from, rank_to, finish_stage, display_name)
    select board.id, p.character_id, p.rank_from, p.rank_to,
      nullif(btrim(p.finish_stage), ''), nullif(btrim(p.display_name), '')
    from jsonb_populate_recordset(null::public.result_placements, p_placements) p
    on conflict(result_id, character_id) do update set
      rank_from = excluded.rank_from, rank_to = excluded.rank_to,
      finish_stage = excluded.finish_stage, display_name = excluded.display_name;
  else
    if p_page_id is not null or jsonb_array_length(p_placements) <> (
      select count(*) from public.result_placements where result_id = board.id
    ) or exists (
      select 1 from jsonb_populate_recordset(null::public.result_placements, p_placements) p
      where not exists (
        select 1 from public.result_placements old where old.result_id = board.id
          and old.tournament_entry_id = p.tournament_entry_id
      )
    ) then
      raise exception '请保留已生成的参赛名单，并在参赛名单页更正角色关联。';
    end if;
    update public.result_placements old
    set rank_from = p.rank_from, rank_to = p.rank_to,
      finish_stage = case when edit.payload ? 'finish_stage'
        then nullif(btrim(p.finish_stage), '') else old.finish_stage end
    from jsonb_array_elements(p_placements) edit(payload)
    cross join lateral jsonb_populate_record(null::public.result_placements, edit.payload) p
    where old.result_id = board.id and old.tournament_entry_id = p.tournament_entry_id;
  end if;
  perform buttervote_private.validate_result_placements(board, board.status = 'published' or board.tournament_id is not null);
  update public.results set title = btrim(p_title), event_date = p_event_date, page_id = p_page_id,
    revision = revision + 1 where id = board.id returning revision into new_revision;
  return new_revision;
end;
$$;
