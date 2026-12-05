-- =============================================================================
-- 0023 — Exclusão administrativa de temporada e de subgasto
-- =============================================================================
-- Regras:
--   * somente o organizador (admin da família dona da temporada) pode excluir;
--   * excluir um subgasto apaga os lançamentos vinculados a ele;
--   * excluir uma temporada apaga despesas, comprovantes, cotas, acertos,
--     sugestões, subgastos e vínculos daquela temporada;
--   * as funções devolvem os `storage_path` dos comprovantes removidos para que
--     o app tente limpar os arquivos do bucket (best-effort).
--
-- Encerrar uma temporada continua sendo a operação normal para preservar o
-- histórico. A exclusão existe para corrigir temporadas criadas por engano.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helper interno: apaga fisicamente as despesas de uma temporada inteira ou de
-- um subgasto específico, devolvendo os caminhos dos comprovantes.
-- -----------------------------------------------------------------------------
create or replace function public.delete_expenses_internal(
  p_season_id uuid,
  p_split_group_id uuid default null
)
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_paths text[];
begin
  select coalesce(array_agg(er.storage_path), '{}'::text[])
    into v_paths
  from public.expense_receipts er
  join public.expenses e on e.id = er.expense_id
  where e.season_id = p_season_id
    and (p_split_group_id is null or e.split_group_id = p_split_group_id);

  delete from public.expense_receipts er
  using public.expenses e
  where er.expense_id = e.id
    and e.season_id = p_season_id
    and (p_split_group_id is null or e.split_group_id = p_split_group_id);

  delete from public.expense_family_shares efs
  using public.expenses e
  where efs.expense_id = e.id
    and e.season_id = p_season_id
    and (p_split_group_id is null or e.split_group_id = p_split_group_id);

  delete from public.expense_members em
  using public.expenses e
  where em.expense_id = e.id
    and e.season_id = p_season_id
    and (p_split_group_id is null or e.split_group_id = p_split_group_id);

  delete from public.expenses
  where season_id = p_season_id
    and (p_split_group_id is null or split_group_id = p_split_group_id);

  return coalesce(v_paths, '{}'::text[]);
end;
$$;

revoke all on function public.delete_expenses_internal(uuid, uuid)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Overview dos subgastos agora informa quantos lançamentos existem em cada um.
-- A UI usa isso para avisar antes de excluir um subgasto com histórico.
-- -----------------------------------------------------------------------------
drop function if exists public.season_split_groups_overview(uuid);

create or replace function public.season_split_groups_overview(p_season_id uuid)
returns table (
  group_id uuid,
  name text,
  family_ids uuid[],
  expense_count integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_season_access(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    g.id,
    g.name,
    coalesce(
      array_agg(gf.family_id order by gf.family_id) filter (where gf.family_id is not null),
      '{}'::uuid[]
    ),
    (
      select count(*)::integer
      from public.expenses e
      where e.split_group_id = g.id
    )
  from public.season_split_groups g
  left join public.season_split_group_families gf on gf.group_id = g.id
  where g.season_id = p_season_id
  group by g.id, g.name
  order by lower(g.name), g.id;
end;
$$;

revoke all on function public.season_split_groups_overview(uuid) from public, anon;
grant execute on function public.season_split_groups_overview(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Sincronização dos subgastos: remover um subgasto agora apaga seus lançamentos.
-- A função inteira já é restrita ao organizador/admin da temporada.
-- -----------------------------------------------------------------------------
drop function if exists public.sync_season_split_groups(uuid, jsonb);

create or replace function public.sync_season_split_groups(
  p_season_id uuid,
  p_groups jsonb
)
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_group jsonb;
  v_group_id uuid;
  v_name text;
  v_family_ids uuid[];
  v_kept uuid[] := '{}'::uuid[];
  v_delete_id uuid;
  v_deleted_paths text[] := '{}'::text[];
begin
  if not public.is_season_organizer(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if p_groups is null or jsonb_typeof(p_groups) <> 'array' then
    raise exception 'SPLIT_GROUPS_INVALID' using errcode = 'check_violation';
  end if;

  for v_group in select * from jsonb_array_elements(p_groups)
  loop
    v_name := trim(coalesce(v_group ->> 'name', ''));
    if char_length(v_name) < 1 or char_length(v_name) > 80 then
      raise exception 'SPLIT_GROUP_NAME_REQUIRED' using errcode = 'check_violation';
    end if;

    begin
      v_group_id := nullif(v_group ->> 'id', '')::uuid;
    exception when invalid_text_representation then
      raise exception 'SPLIT_GROUP_NOT_FOUND' using errcode = 'check_violation';
    end;

    select coalesce(array_agg(distinct value::uuid), '{}'::uuid[])
      into v_family_ids
    from jsonb_array_elements_text(coalesce(v_group -> 'family_ids', '[]'::jsonb)) as t(value);

    if coalesce(array_length(v_family_ids, 1), 0) = 0 then
      raise exception 'SPLIT_GROUP_REQUIRES_FAMILIES' using errcode = 'check_violation';
    end if;

    if exists (
      select 1
      from unnest(v_family_ids) as f(family_id)
      where not exists (
        select 1
        from public.season_families sf
        where sf.season_id = p_season_id
          and sf.family_id = f.family_id
          and sf.status = 'active'
      )
    ) then
      raise exception 'SPLIT_GROUP_FAMILY_NOT_IN_SEASON' using errcode = 'check_violation';
    end if;

    if exists (
      select 1
      from public.season_split_groups g
      where g.season_id = p_season_id
        and lower(g.name) = lower(v_name)
        and (v_group_id is null or g.id <> v_group_id)
    ) then
      raise exception 'SPLIT_GROUP_DUPLICATE_NAME' using errcode = 'check_violation';
    end if;

    if v_group_id is null then
      insert into public.season_split_groups (season_id, name)
      values (p_season_id, v_name)
      returning id into v_group_id;
    else
      update public.season_split_groups
      set name = v_name
      where id = v_group_id
        and season_id = p_season_id
      returning id into v_group_id;

      if v_group_id is null then
        raise exception 'SPLIT_GROUP_NOT_FOUND' using errcode = 'check_violation';
      end if;
    end if;

    delete from public.season_split_group_families where group_id = v_group_id;

    insert into public.season_split_group_families (group_id, family_id)
    select v_group_id, family_id
    from unnest(v_family_ids) as f(family_id);

    v_kept := array_append(v_kept, v_group_id);
  end loop;

  for v_delete_id in
    select g.id
    from public.season_split_groups g
    where g.season_id = p_season_id
      and g.id <> all (v_kept)
  loop
    -- Exclusão permitida ao organizador: os lançamentos do subgasto saem junto.
    v_deleted_paths := v_deleted_paths || public.delete_expenses_internal(
      p_season_id,
      v_delete_id
    );

    delete from public.season_split_groups where id = v_delete_id;
  end loop;

  return coalesce(v_deleted_paths, '{}'::text[]);
end;
$$;

revoke all on function public.sync_season_split_groups(uuid, jsonb) from public, anon;
grant execute on function public.sync_season_split_groups(uuid, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Exclusão completa de uma temporada (organizador/admin).
-- -----------------------------------------------------------------------------
create or replace function public.delete_season(p_season_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season public.seasons;
  v_paths text[];
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_season
  from public.seasons
  where id = p_season_id
  for update;

  if v_season.id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_season_organizer(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  v_paths := public.delete_expenses_internal(p_season_id, null);

  delete from public.settlement_suggestions where season_id = p_season_id;
  delete from public.settlements where season_id = p_season_id;
  delete from public.season_split_groups where season_id = p_season_id;
  delete from public.season_families where season_id = p_season_id;
  delete from public.season_members where season_id = p_season_id;

  -- Registra a exclusão antes de apagar a temporada; o log permanece na família.
  insert into public.audit_logs (
    family_id, user_id, action, entity_type, entity_id, old_data, new_data
  )
  values (
    v_season.family_id,
    auth.uid(),
    'seasons.delete',
    'seasons',
    v_season.id,
    to_jsonb(v_season),
    null
  );

  delete from public.seasons where id = p_season_id;

  return coalesce(v_paths, '{}'::text[]);
end;
$$;

revoke all on function public.delete_season(uuid) from public, anon;
grant execute on function public.delete_season(uuid) to authenticated;
