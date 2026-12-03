-- =============================================================================
-- 0022 — Subgastos (grupos de rateio) por temporada
-- =============================================================================
-- Uma temporada pode ter despesas gerais (rateio entre TODAS as famílias
-- participantes, comportamento padrão) e despesas de um subgasto (rateio
-- apenas entre as famílias escolhidas naquele subgasto).
--
-- Exemplo: "Cerveja" reúne 3 das 10 famílias. Os lançamentos desse subgasto são
-- divididos somente entre essas 3; os demais lançamentos continuam entre as 10.
--
-- O saldo oficial (`season_family_balances`) não muda: ele já soma as cotas de
-- `expense_family_shares`, que passam a conter apenas as famílias do subgasto.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table if not exists public.season_split_groups (
  id uuid primary key default public.gen_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create unique index if not exists season_split_groups_name_idx
  on public.season_split_groups (season_id, lower(name));
create index if not exists season_split_groups_season_idx
  on public.season_split_groups (season_id);

comment on table public.season_split_groups is
  'Subgastos de uma temporada. Cada lançamento vinculado é rateado apenas entre as famílias do subgasto.';

create table if not exists public.season_split_group_families (
  id uuid primary key default public.gen_uuid(),
  group_id uuid not null references public.season_split_groups (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete restrict,
  constraint season_split_group_families_unique unique (group_id, family_id)
);

create index if not exists season_split_group_families_group_idx
  on public.season_split_group_families (group_id);
create index if not exists season_split_group_families_family_idx
  on public.season_split_group_families (family_id);

-- Despesa passa a poder pertencer a um subgasto (nulo = rateio geral).
alter table public.expenses
  add column if not exists split_group_id uuid
  references public.season_split_groups (id) on delete restrict;

create index if not exists expenses_split_group_idx
  on public.expenses (split_group_id);

create or replace function public.validate_expense_split_group()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season_id uuid;
begin
  if new.split_group_id is null then
    return new;
  end if;

  select g.season_id into v_season_id
  from public.season_split_groups g
  where g.id = new.split_group_id;

  if v_season_id is null then
    raise exception 'SPLIT_GROUP_NOT_FOUND' using errcode = 'check_violation';
  end if;

  if v_season_id <> new.season_id then
    raise exception 'SPLIT_GROUP_NOT_IN_SEASON' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_expense_split_group() from public, anon, authenticated;

drop trigger if exists expenses_validate_split_group on public.expenses;
create trigger expenses_validate_split_group
before insert or update of split_group_id, season_id on public.expenses
for each row execute function public.validate_expense_split_group();

-- -----------------------------------------------------------------------------
-- RLS: leitura para quem participa da temporada; escrita só pelas RPCs.
-- -----------------------------------------------------------------------------
alter table public.season_split_groups enable row level security;
alter table public.season_split_group_families enable row level security;

drop policy if exists season_split_groups_select_member on public.season_split_groups;
create policy season_split_groups_select_member on public.season_split_groups
  for select to authenticated
  using (public.has_season_access(season_id));

drop policy if exists season_split_group_families_select_member
  on public.season_split_group_families;
create policy season_split_group_families_select_member
  on public.season_split_group_families
  for select to authenticated
  using (
    exists (
      select 1
      from public.season_split_groups g
      where g.id = group_id
        and public.has_season_access(g.season_id)
    )
  );

grant select, insert, update, delete on table public.season_split_groups
  to authenticated, service_role;
grant select, insert, update, delete on table public.season_split_group_families
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Divisão igualitária: geral (todas as famílias) ou subgasto (famílias dele).
-- -----------------------------------------------------------------------------
drop function if exists public.insert_expense_family_shares(uuid, bigint, uuid);

create or replace function public.insert_expense_family_shares(
  p_expense_id uuid,
  p_amount_cents bigint,
  p_season_id uuid,
  p_split_group_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_families uuid[];
  v_count integer;
  v_base bigint;
  v_rest bigint;
begin
  if p_split_group_id is null then
    select array_agg(sf.family_id order by sf.family_id)
      into v_families
    from public.season_families sf
    where sf.season_id = p_season_id
      and sf.status = 'active';
  else
    if not exists (
      select 1
      from public.season_split_groups g
      where g.id = p_split_group_id
        and g.season_id = p_season_id
    ) then
      raise exception 'SPLIT_GROUP_NOT_IN_SEASON' using errcode = 'check_violation';
    end if;

    select array_agg(gf.family_id order by gf.family_id)
      into v_families
    from public.season_split_group_families gf
    join public.season_families sf
      on sf.season_id = p_season_id
     and sf.family_id = gf.family_id
     and sf.status = 'active'
    where gf.group_id = p_split_group_id;
  end if;

  v_count := coalesce(array_length(v_families, 1), 0);

  if v_count = 0 then
    if p_split_group_id is null then
      raise exception 'SEASON_REQUIRES_FAMILIES' using errcode = 'check_violation';
    end if;
    raise exception 'SPLIT_GROUP_EMPTY' using errcode = 'check_violation';
  end if;

  if p_amount_cents < v_count then
    raise exception 'AMOUNT_TOO_SMALL_TO_SPLIT' using errcode = 'check_violation';
  end if;

  v_base := p_amount_cents / v_count;
  v_rest := p_amount_cents % v_count;

  insert into public.expense_family_shares (expense_id, family_id, share_cents)
  select
    p_expense_id,
    f.family_id,
    v_base + case when f.ord <= v_rest then 1 else 0 end
  from unnest(v_families) with ordinality as f(family_id, ord);
end;
$$;

revoke all on function public.insert_expense_family_shares(uuid, bigint, uuid, uuid)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- create_family_expense (agora aceita o subgasto)
-- -----------------------------------------------------------------------------
drop function if exists public.create_family_expense(uuid, text, bigint, uuid, uuid, date, text);

create or replace function public.create_family_expense(
  p_season_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_category_id uuid default null,
  p_payer_family_id uuid default null,
  p_purchased_at date default current_date,
  p_notes text default null,
  p_split_group_id uuid default null
)
returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_payer_family uuid;
  v_my_family uuid;
  v_payer_member uuid;
  v_expense public.expenses;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.is_season_participant(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if not public.is_season_open(p_season_id) then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  v_description := trim(coalesce(p_description, ''));
  if char_length(v_description) < 1 or char_length(v_description) > 200 then
    raise exception 'DESCRIPTION_REQUIRED' using errcode = 'check_violation';
  end if;

  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'INVALID_AMOUNT' using errcode = 'check_violation';
  end if;

  v_my_family := public.current_family_id();
  v_payer_family := coalesce(p_payer_family_id, v_my_family);

  if not exists (
    select 1 from public.season_families sf
    where sf.season_id = p_season_id
      and sf.family_id = v_payer_family
      and sf.status = 'active'
  ) then
    raise exception 'PAYER_FAMILY_NOT_IN_SEASON' using errcode = 'check_violation';
  end if;

  if p_split_group_id is not null and not exists (
    select 1 from public.season_split_groups g
    where g.id = p_split_group_id
      and g.season_id = p_season_id
  ) then
    raise exception 'SPLIT_GROUP_NOT_IN_SEASON' using errcode = 'check_violation';
  end if;

  if v_payer_family = v_my_family then
    v_payer_member := public.current_family_member_id(v_payer_family);
  else
    v_payer_member := public.family_representative_member_id(v_payer_family);
  end if;

  if v_payer_member is null then
    raise exception 'PAYER_REQUIRED' using errcode = 'check_violation';
  end if;

  insert into public.expenses (
    season_id,
    description,
    amount_cents,
    category_id,
    payer_id,
    payer_family_id,
    created_by,
    purchased_at,
    notes,
    split_group_id
  )
  values (
    p_season_id,
    v_description,
    p_amount_cents,
    p_category_id,
    v_payer_member,
    v_payer_family,
    auth.uid(),
    coalesce(p_purchased_at, current_date),
    nullif(trim(coalesce(p_notes, '')), ''),
    p_split_group_id
  )
  returning * into v_expense;

  perform public.insert_expense_family_shares(
    v_expense.id, p_amount_cents, p_season_id, p_split_group_id
  );

  return v_expense;
end;
$$;

revoke all on function public.create_family_expense(uuid, text, bigint, uuid, uuid, date, text, uuid)
  from public, anon;
grant execute on function public.create_family_expense(uuid, text, bigint, uuid, uuid, date, text, uuid)
  to authenticated;

-- -----------------------------------------------------------------------------
-- update_family_expense (troca de subgasto recalcula as cotas)
-- -----------------------------------------------------------------------------
drop function if exists public.update_family_expense(uuid, text, bigint, uuid, uuid, date, text);

create or replace function public.update_family_expense(
  p_expense_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_category_id uuid default null,
  p_payer_family_id uuid default null,
  p_purchased_at date default current_date,
  p_notes text default null,
  p_split_group_id uuid default null
)
returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.expenses;
  v_description text;
  v_payer_family uuid;
  v_my_family uuid;
  v_payer_member uuid;
  v_updated public.expenses;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_existing
  from public.expenses
  where id = p_expense_id
  for update;

  if v_existing.id is null then
    raise exception 'EXPENSE_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if v_existing.created_by <> auth.uid() and not public.is_season_organizer(v_existing.season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if v_existing.status <> 'active' then
    raise exception 'EXPENSE_CANCELLED' using errcode = 'check_violation';
  end if;

  if not public.is_season_open(v_existing.season_id) then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  v_description := trim(coalesce(p_description, ''));
  if char_length(v_description) < 1 or char_length(v_description) > 200 then
    raise exception 'DESCRIPTION_REQUIRED' using errcode = 'check_violation';
  end if;

  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'INVALID_AMOUNT' using errcode = 'check_violation';
  end if;

  v_my_family := public.current_family_id();
  v_payer_family := coalesce(p_payer_family_id, v_my_family);

  if not exists (
    select 1 from public.season_families sf
    where sf.season_id = v_existing.season_id
      and sf.family_id = v_payer_family
      and sf.status = 'active'
  ) then
    raise exception 'PAYER_FAMILY_NOT_IN_SEASON' using errcode = 'check_violation';
  end if;

  if p_split_group_id is not null and not exists (
    select 1 from public.season_split_groups g
    where g.id = p_split_group_id
      and g.season_id = v_existing.season_id
  ) then
    raise exception 'SPLIT_GROUP_NOT_IN_SEASON' using errcode = 'check_violation';
  end if;

  if v_payer_family = v_my_family then
    v_payer_member := public.current_family_member_id(v_payer_family);
  else
    v_payer_member := public.family_representative_member_id(v_payer_family);
  end if;

  if v_payer_member is null then
    raise exception 'PAYER_REQUIRED' using errcode = 'check_violation';
  end if;

  delete from public.expense_family_shares where expense_id = p_expense_id;

  update public.expenses
  set description = v_description,
      amount_cents = p_amount_cents,
      category_id = p_category_id,
      payer_id = v_payer_member,
      payer_family_id = v_payer_family,
      purchased_at = coalesce(p_purchased_at, v_existing.purchased_at),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      split_group_id = p_split_group_id
  where id = p_expense_id
  returning * into v_updated;

  perform public.insert_expense_family_shares(
    p_expense_id, p_amount_cents, v_existing.season_id, p_split_group_id
  );

  return v_updated;
end;
$$;

revoke all on function public.update_family_expense(uuid, text, bigint, uuid, uuid, date, text, uuid)
  from public, anon;
grant execute on function public.update_family_expense(uuid, text, bigint, uuid, uuid, date, text, uuid)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Leitura dos subgastos da temporada
-- -----------------------------------------------------------------------------
create or replace function public.season_split_groups_overview(p_season_id uuid)
returns table (
  group_id uuid,
  name text,
  family_ids uuid[]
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
-- Sincronização dos subgastos ao criar/editar a temporada
-- -----------------------------------------------------------------------------
create or replace function public.sync_season_split_groups(
  p_season_id uuid,
  p_groups jsonb
)
returns void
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
    if exists (
      select 1 from public.expenses e
      where e.split_group_id = v_delete_id
    ) then
      raise exception 'SPLIT_GROUP_IN_USE' using errcode = 'check_violation';
    end if;

    delete from public.season_split_groups where id = v_delete_id;
  end loop;
end;
$$;

revoke all on function public.sync_season_split_groups(uuid, jsonb) from public, anon;
grant execute on function public.sync_season_split_groups(uuid, jsonb) to authenticated;
