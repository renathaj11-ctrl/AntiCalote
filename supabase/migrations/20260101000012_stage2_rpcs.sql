-- =============================================================================
-- 0012 — RPCs transacionais da Etapa 2
-- =============================================================================
-- Operações que tocam mais de uma tabela (temporada + participantes,
-- grupo + integrantes) precisam ser atômicas: ou tudo grava, ou nada grava.
-- Toda autorização é revalidada aqui, além do RLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- create_season: cria a temporada e seus participantes no mesmo commit.
-- -----------------------------------------------------------------------------
create or replace function public.create_season(
  p_family_id uuid,
  p_name text,
  p_description text default null,
  p_start_date date default current_date,
  p_end_date date default null,
  p_status public.season_status default 'planned',
  p_family_member_ids uuid[] default '{}'
)
returns public.seasons
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season public.seasons;
  v_requested integer;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.is_family_admin(p_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if coalesce(array_length(p_family_member_ids, 1), 0) = 0 then
    raise exception 'SEASON_REQUIRES_PARTICIPANTS' using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from unnest(p_family_member_ids) as requested(id)
    left join public.family_members fm
      on fm.id = requested.id
     and fm.family_id = p_family_id
     and fm.status = 'active'
    where fm.id is null
  ) then
    raise exception 'INVALID_PARTICIPANT' using errcode = 'check_violation';
  end if;

  insert into public.seasons (family_id, name, description, start_date, end_date, status)
  values (p_family_id, trim(p_name), p_description, p_start_date, p_end_date, coalesce(p_status, 'planned'))
  returning * into v_season;

  insert into public.season_members (season_id, family_member_id)
  select v_season.id, distinct_ids.id
  from (select distinct unnest(p_family_member_ids) as id) as distinct_ids;

  select count(*)::integer into v_requested
  from public.season_members
  where season_id = v_season.id and status = 'active';

  if v_requested = 0 then
    raise exception 'SEASON_REQUIRES_PARTICIPANTS' using errcode = 'check_violation';
  end if;

  return v_season;
end;
$$;

revoke all on function public.create_season(uuid, text, text, date, date, public.season_status, uuid[])
  from public, anon;
grant execute on function public.create_season(uuid, text, text, date, date, public.season_status, uuid[])
  to authenticated;

-- -----------------------------------------------------------------------------
-- update_season: edita metadados e status; a família nunca muda.
-- -----------------------------------------------------------------------------
create or replace function public.update_season(
  p_season_id uuid,
  p_name text,
  p_description text,
  p_start_date date,
  p_end_date date,
  p_status public.season_status
)
returns public.seasons
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
  v_season public.seasons;
begin
  v_family_id := public.season_family_id(p_season_id);

  if v_family_id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_family_admin(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  update public.seasons
  set name = trim(p_name),
      description = p_description,
      start_date = p_start_date,
      end_date = p_end_date,
      status = coalesce(p_status, status)
  where id = p_season_id
  returning * into v_season;

  return v_season;
end;
$$;

revoke all on function public.update_season(uuid, text, text, date, date, public.season_status)
  from public, anon;
grant execute on function public.update_season(uuid, text, text, date, date, public.season_status)
  to authenticated;

-- -----------------------------------------------------------------------------
-- set_season_members: substitui o conjunto ativo de participantes.
-- Quem sai vira `removed` e mantém despesas/saldos históricos.
-- -----------------------------------------------------------------------------
create or replace function public.set_season_members(
  p_season_id uuid,
  p_family_member_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
  v_status public.season_status;
  v_active integer;
begin
  select s.family_id, s.status into v_family_id, v_status
  from public.seasons s
  where s.id = p_season_id;

  if v_family_id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_family_admin(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if v_status = 'closed' then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  if coalesce(array_length(p_family_member_ids, 1), 0) = 0 then
    raise exception 'SEASON_REQUIRES_PARTICIPANTS' using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from unnest(p_family_member_ids) as requested(id)
    left join public.family_members fm
      on fm.id = requested.id
     and fm.family_id = v_family_id
     and fm.status = 'active'
    where fm.id is null
  ) then
    raise exception 'INVALID_PARTICIPANT' using errcode = 'check_violation';
  end if;

  update public.season_members
  set status = 'removed'
  where season_id = p_season_id
    and status = 'active'
    and family_member_id <> all (p_family_member_ids);

  insert into public.season_members (season_id, family_member_id, status)
  select p_season_id, distinct_ids.id, 'active'
  from (select distinct unnest(p_family_member_ids) as id) as distinct_ids
  on conflict (season_id, family_member_id)
  do update set status = 'active';

  select count(*)::integer into v_active
  from public.season_members
  where season_id = p_season_id and status = 'active';

  return v_active;
end;
$$;

revoke all on function public.set_season_members(uuid, uuid[]) from public, anon;
grant execute on function public.set_season_members(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- create_expense_group / update_expense_group
-- -----------------------------------------------------------------------------
create or replace function public.create_expense_group(
  p_family_id uuid,
  p_name text,
  p_description text default null,
  p_family_member_ids uuid[] default '{}'
)
returns public.expense_groups
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_group public.expense_groups;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.is_family_admin(p_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if coalesce(array_length(p_family_member_ids, 1), 0) = 0 then
    raise exception 'GROUP_REQUIRES_MEMBERS' using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from unnest(p_family_member_ids) as requested(id)
    left join public.family_members fm
      on fm.id = requested.id
     and fm.family_id = p_family_id
     and fm.status = 'active'
    where fm.id is null
  ) then
    raise exception 'INVALID_PARTICIPANT' using errcode = 'check_violation';
  end if;

  insert into public.expense_groups (family_id, name, description)
  values (p_family_id, trim(p_name), p_description)
  returning * into v_group;

  insert into public.expense_group_members (group_id, family_member_id)
  select v_group.id, distinct_ids.id
  from (select distinct unnest(p_family_member_ids) as id) as distinct_ids;

  return v_group;
end;
$$;

revoke all on function public.create_expense_group(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.create_expense_group(uuid, text, text, uuid[]) to authenticated;

create or replace function public.update_expense_group(
  p_group_id uuid,
  p_name text,
  p_description text,
  p_family_member_ids uuid[]
)
returns public.expense_groups
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
  v_group public.expense_groups;
begin
  select g.family_id into v_family_id
  from public.expense_groups g
  where g.id = p_group_id;

  if v_family_id is null then
    raise exception 'GROUP_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_family_admin(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if coalesce(array_length(p_family_member_ids, 1), 0) = 0 then
    raise exception 'GROUP_REQUIRES_MEMBERS' using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from unnest(p_family_member_ids) as requested(id)
    left join public.family_members fm
      on fm.id = requested.id
     and fm.family_id = v_family_id
     and fm.status = 'active'
    where fm.id is null
  ) then
    raise exception 'INVALID_PARTICIPANT' using errcode = 'check_violation';
  end if;

  update public.expense_groups
  set name = trim(p_name), description = p_description
  where id = p_group_id
  returning * into v_group;

  delete from public.expense_group_members where group_id = p_group_id;

  insert into public.expense_group_members (group_id, family_member_id)
  select p_group_id, distinct_ids.id
  from (select distinct unnest(p_family_member_ids) as id) as distinct_ids;

  return v_group;
end;
$$;

revoke all on function public.update_expense_group(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.update_expense_group(uuid, text, text, uuid[]) to authenticated;
