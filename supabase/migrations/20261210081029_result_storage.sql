create table public.results (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  event_date date,
  tournament_id uuid unique references public.tournaments(id) on delete restrict,
  page_id uuid references public.site_pages(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  revision integer not null default 1 check (revision > 0),
  rule_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'published' or published_at is not null),
  check (tournament_id is null or page_id is null)
);

create table public.result_placements (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references public.results(id) on delete cascade,
  tournament_entry_id uuid references public.tournament_entries(id) on delete restrict,
  character_id uuid references public.characters(id) on delete restrict,
  rank_from integer not null,
  rank_to integer not null,
  finish_stage text check (char_length(btrim(finish_stage)) between 1 and 80),
  display_name text check (char_length(btrim(display_name)) between 1 and 160),
  check (num_nonnulls(tournament_entry_id, character_id) = 1),
  check (rank_from >= 1 and rank_to >= rank_from),
  unique (result_id, tournament_entry_id),
  unique (result_id, character_id)
);
create index result_placements_result_rank_idx on public.result_placements(result_id, rank_from);
create index result_placements_entry_idx on public.result_placements(tournament_entry_id)
  where tournament_entry_id is not null;
create index result_placements_character_idx on public.result_placements(character_id)
  where character_id is not null;
create index results_page_idx on public.results(page_id) where page_id is not null;

create table buttervote_private.result_generation_sources (
  result_id uuid primary key references public.results(id) on delete cascade,
  contest_ids uuid[] not null check (cardinality(contest_ids) > 0),
  draw_log_ids uuid[] not null check (cardinality(draw_log_ids) > 0),
  input_revision text not null
);
revoke all on buttervote_private.result_generation_sources from public, anon, authenticated, service_role;

alter table public.results enable row level security;
alter table public.result_placements enable row level security;
revoke all on public.results, public.result_placements from public, anon, authenticated, service_role;
grant select (id, title, event_date, tournament_id, status, published_at, revision, rule_version,
  created_at, updated_at) on public.results to anon, authenticated;
grant select on public.result_placements to anon, authenticated;
grant select on public.results, public.result_placements to service_role;
create policy "Read published results" on public.results for select to anon, authenticated
  using (status = 'published');
create policy "Read published result placements" on public.result_placements for select to anon, authenticated
  using (exists (select 1 from public.results r where r.id = result_id and r.status = 'published'));

create trigger set_results_updated_at before update on public.results
  for each row execute function public.set_updated_at();

create function buttervote_private.validate_result_placements(p_result public.results, p_complete boolean)
returns void language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.result_placements p
    left join public.tournament_entries e on e.id = p.tournament_entry_id
    where p.result_id = p_result.id and e.tournament_id is distinct from p_result.tournament_id
  ) then
    raise exception '名次明细须关联本届参赛者，历史榜单须直接关联角色。';
  end if;
  if not p_complete then return; end if;

  if not exists (select 1 from public.result_placements where result_id = p_result.id) then
    raise exception '请先填写榜单名次。';
  end if;
  if exists (
    select 1 from (
      select rank_from, rank_to, count(*) occupants,
        lag(rank_to, 1, 0) over (order by rank_from, rank_to) previous_rank_to
      from public.result_placements where result_id = p_result.id
      group by rank_from, rank_to
    ) ranks
    where rank_from::bigint <> previous_rank_to::bigint + 1
      or occupants <> rank_to::bigint - rank_from + 1
  ) then
    raise exception '名次须从第 1 名连续排列，且每个并列区间的人数必须等于名次数。';
  end if;
  if p_result.tournament_id is not null and exists (
    select 1 from public.result_placements p
    join public.tournament_entries e on e.id = p.tournament_entry_id
    where p.result_id = p_result.id and e.character_id is null
  ) then
    raise exception '请先在参赛名单中补齐所有获名次选手的角色关联。';
  end if;
end;
$$;

create function public.create_historical_result(p_title text)
returns uuid language sql security definer set search_path = '' as $$
  insert into public.results(title) values (btrim(p_title)) returning id;
$$;

create function public.save_result(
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
    update public.result_placements old set rank_from = p.rank_from, rank_to = p.rank_to
    from jsonb_populate_recordset(null::public.result_placements, p_placements) p
    where old.result_id = board.id and old.tournament_entry_id = p.tournament_entry_id;
  end if;
  perform buttervote_private.validate_result_placements(board, board.status = 'published' or board.tournament_id is not null);
  update public.results set title = btrim(p_title), event_date = p_event_date, page_id = p_page_id,
    revision = revision + 1 where id = board.id returning revision into new_revision;
  return new_revision;
end;
$$;

create function buttervote_private.assert_result_sources_public(p_result_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  source_ids uuid[];
  hidden_sources text;
begin
  select contest_ids into source_ids from buttervote_private.result_generation_sources
  where result_id = p_result_id;
  if not found then raise exception '缺少站内榜单的赛程依据，无法发布。'; end if;

  perform 1 from public.contests where id = any(source_ids) order by id for update;
  perform 1 from public.contest_calling_sessions where contest_id = any(source_ids)
    order by id for share;

  select string_agg(coalesce(c.title, '已删除的投票 ' || source.id), '、' order by c.title, source.id)
  into hidden_sources from unnest(source_ids) source(id)
  left join public.contests c on c.id = source.id
  left join public.get_contest_result_visibility(source_ids, false) v on v.contest_id = source.id
  where not coalesce(v.full_results_visible, false) or c.status not in ('closed', 'published');
  if hidden_sources is not null then
    raise exception '请先公开这些场次的完整结果：%', hidden_sources;
  end if;
  perform t.candidate_id from public.get_visible_contest_tallies(source_ids, false) t;
end;
$$;

create function public.set_result_publication(p_result_id uuid, p_revision integer, p_publish boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  board public.results;
  new_revision integer;
begin
  select * into board from public.results where id = p_result_id for update;
  if not found then raise exception '榜单不存在。'; end if;
  if board.revision is distinct from p_revision then
    raise exception '榜单已被更新，请刷新后重试。';
  end if;
  if (board.status = 'published') = p_publish then return board.revision; end if;
  if p_publish then
    perform buttervote_private.validate_result_placements(board, true);
    if board.tournament_id is not null and board.published_at is null then
      perform buttervote_private.assert_result_sources_public(board.id);
    end if;
  end if;
  update public.results set status = case when p_publish then 'published' else 'draft' end,
    published_at = case when p_publish then coalesce(published_at, now()) else published_at end,
    revision = revision + 1 where id = board.id returning revision into new_revision;
  return new_revision;
end;
$$;

create function buttervote_private.result_detail(p_result_id uuid, p_published_only boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'title', r.title, 'event_date', r.event_date, 'status', r.status,
    'published_at', r.published_at, 'tournament_id', r.tournament_id, 'revision', r.revision,
    'rule_version', r.rule_version, 'page', case when page.id is not null then jsonb_build_object(
      'id', page.id, 'title', page.title, 'slug', page.slug, 'visibility', page.visibility
    ) end,
    'placements', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'character_id', c.id, 'character_name', c.name_zh,
        'tournament_entry_id', p.tournament_entry_id, 'rank_from', p.rank_from,
        'rank_to', p.rank_to, 'finish_stage', p.finish_stage, 'display_name', p.display_name,
        'name', coalesce(p.display_name, c.name_zh, root.name, '参赛者')
      ) order by p.rank_from, p.rank_to, coalesce(p.display_name, c.name_zh, root.name), p.id), '[]')
      from public.result_placements p
      left join public.tournament_entries e on e.id = p.tournament_entry_id
      left join public.characters c on c.id = coalesce(e.character_id, p.character_id)
      left join public.candidates root on root.id = e.root_candidate_id
      where p.result_id = r.id
    )
  )
  from public.results r left join public.site_pages page on page.id = r.page_id
    and (not p_published_only or page.visibility = 'public')
  where r.id = p_result_id and (not p_published_only or r.status = 'published');
$$;

create function public.get_result_admin(p_result_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select buttervote_private.result_detail(p_result_id, false) ||
    jsonb_build_object('source_contests', (
      select coalesce(jsonb_agg(jsonb_build_object('id', source_id, 'title', c.title) order by c.title, source_id), '[]')
      from buttervote_private.result_generation_sources s
      cross join lateral unnest(s.contest_ids) source_id
      left join public.contests c on c.id = source_id
      where s.result_id = p_result_id
    ));
$$;

create function public.get_published_result(p_result_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select buttervote_private.result_detail(p_result_id, true);
$$;

revoke all on function buttervote_private.validate_result_placements(public.results, boolean),
  buttervote_private.assert_result_sources_public(uuid), buttervote_private.result_detail(uuid, boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.create_historical_result(text),
  public.save_result(uuid, integer, text, date, uuid, jsonb), public.set_result_publication(uuid, integer, boolean),
  public.get_result_admin(uuid), public.get_published_result(uuid)
  from public, anon, authenticated;
grant execute on function public.create_historical_result(text),
  public.save_result(uuid, integer, text, date, uuid, jsonb), public.set_result_publication(uuid, integer, boolean),
  public.get_result_admin(uuid) to service_role;
grant execute on function public.get_published_result(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
