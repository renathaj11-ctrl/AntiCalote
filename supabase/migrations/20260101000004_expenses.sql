-- =============================================================================
-- 0004 — Despesas, divisão e comprovantes
-- =============================================================================
-- Integridade central deste módulo:
--   * amount_cents > 0
--   * soma(expense_members.share_cents) = expenses.amount_cents
--   * pagador e participantes pertencem à temporada e estão ativos
--   * nenhuma exclusão física: cancelamento via status
-- =============================================================================

create table if not exists public.expenses (
  id uuid primary key default public.gen_uuid(),
  season_id uuid not null references public.seasons (id) on delete restrict,
  description text not null check (char_length(trim(description)) between 1 and 200),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 9000000000000000),
  category_id uuid references public.categories (id) on delete restrict,
  payer_id uuid not null references public.family_members (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  purchased_at date not null default current_date,
  notes text check (notes is null or char_length(notes) <= 2000),
  status public.expense_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists expenses_season_date_idx
  on public.expenses (season_id, purchased_at desc);
create index if not exists expenses_season_status_idx
  on public.expenses (season_id, status);
create index if not exists expenses_payer_idx
  on public.expenses (payer_id);
create index if not exists expenses_category_idx
  on public.expenses (category_id);
create index if not exists expenses_created_by_idx
  on public.expenses (created_by);

create trigger expenses_set_updated_at
before update on public.expenses
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- expense_members — quem divide a despesa e quanto
-- -----------------------------------------------------------------------------
create table if not exists public.expense_members (
  id uuid primary key default public.gen_uuid(),
  expense_id uuid not null references public.expenses (id) on delete restrict,
  family_member_id uuid not null references public.family_members (id) on delete restrict,
  share_cents bigint not null check (share_cents > 0),
  created_at timestamptz not null default now(),
  constraint expense_members_unique unique (expense_id, family_member_id)
);

create index if not exists expense_members_expense_idx
  on public.expense_members (expense_id);
create index if not exists expense_members_member_idx
  on public.expense_members (family_member_id);

-- -----------------------------------------------------------------------------
-- expense_receipts — metadados do arquivo (o binário fica no Storage privado)
-- -----------------------------------------------------------------------------
create table if not exists public.expense_receipts (
  id uuid primary key default public.gen_uuid(),
  expense_id uuid not null references public.expenses (id) on delete restrict,
  storage_path text not null unique check (char_length(storage_path) between 1 and 1024),
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null check (
    mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf')
  ),
  file_size bigint not null check (file_size > 0 and file_size <= 10485760),
  created_at timestamptz not null default now()
);

create index if not exists expense_receipts_expense_idx
  on public.expense_receipts (expense_id);

-- -----------------------------------------------------------------------------
-- Validação: pagador e participantes pertencem à temporada ativa
-- -----------------------------------------------------------------------------
create or replace function public.assert_season_member(p_season_id uuid, p_family_member_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.season_members sm
    join public.family_members fm on fm.id = sm.family_member_id
    where sm.season_id = p_season_id
      and sm.family_member_id = p_family_member_id
      and sm.status = 'active'
      and fm.status = 'active'
  ) then
    raise exception 'MEMBER_NOT_IN_SEASON: % não participa ativamente da temporada %',
      p_family_member_id, p_season_id
      using errcode = 'check_violation';
  end if;
end;
$$;

create or replace function public.validate_expense_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
begin
  select s.family_id into v_family_id from public.seasons s where s.id = new.season_id;
  if v_family_id is null then
    raise exception 'SEASON_NOT_FOUND: %', new.season_id using errcode = 'check_violation';
  end if;

  -- Pagador precisa ser participante ativo da temporada.
  perform public.assert_season_member(new.season_id, new.payer_id);

  -- Categoria, quando informada, deve ser padrão ou da mesma família.
  if new.category_id is not null then
    if not exists (
      select 1 from public.categories c
      where c.id = new.category_id
        and (c.family_id is null or c.family_id = v_family_id)
    ) then
      raise exception 'CATEGORY_NOT_IN_FAMILY: %', new.category_id using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists expenses_validate_row on public.expenses;
create trigger expenses_validate_row
before insert or update of season_id, payer_id, category_id on public.expenses
for each row execute function public.validate_expense_row();

create or replace function public.validate_expense_member_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season_id uuid;
begin
  select e.season_id into v_season_id from public.expenses e where e.id = new.expense_id;
  if v_season_id is null then
    raise exception 'EXPENSE_NOT_FOUND: %', new.expense_id using errcode = 'check_violation';
  end if;

  perform public.assert_season_member(v_season_id, new.family_member_id);
  return new;
end;
$$;

drop trigger if exists expense_members_validate_row on public.expense_members;
create trigger expense_members_validate_row
before insert or update of expense_id, family_member_id on public.expense_members
for each row execute function public.validate_expense_member_row();

-- -----------------------------------------------------------------------------
-- Invariante: soma das partes = valor da despesa
-- Constraint trigger DEFERRABLE: valida no COMMIT, depois de inserir todas as
-- partes de uma vez. Qualquer falha desfaz a transação inteira.
-- -----------------------------------------------------------------------------
create or replace function public.check_expense_share_total()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_expense_id uuid;
  v_amount bigint;
  v_sum bigint;
begin
  v_expense_id := coalesce(new.expense_id, old.expense_id);

  select e.amount_cents into v_amount from public.expenses e where e.id = v_expense_id;
  if v_amount is null then
    return null;
  end if;

  select coalesce(sum(em.share_cents), 0) into v_sum
  from public.expense_members em
  where em.expense_id = v_expense_id;

  if v_sum <> v_amount then
    raise exception 'EXPENSE_SHARES_MISMATCH: partes somam % centavos, despesa vale % centavos',
      v_sum, v_amount
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

drop trigger if exists expense_members_share_total on public.expense_members;
create constraint trigger expense_members_share_total
after insert or update or delete on public.expense_members
deferrable initially deferred
for each row execute function public.check_expense_share_total();

-- Variante para a tabela expenses (campo NEW.id em vez de expense_id).
create or replace function public.check_expense_share_total_from_expense()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sum bigint;
begin
  select coalesce(sum(em.share_cents), 0) into v_sum
  from public.expense_members em
  where em.expense_id = new.id;

  if v_sum <> new.amount_cents then
    raise exception 'EXPENSE_SHARES_MISMATCH: partes somam % centavos, despesa vale % centavos',
      v_sum, new.amount_cents
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

drop trigger if exists expenses_amount_total on public.expenses;
create constraint trigger expenses_amount_total
after update of amount_cents on public.expenses
deferrable initially deferred
for each row execute function public.check_expense_share_total_from_expense();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.expenses enable row level security;
alter table public.expense_members enable row level security;
alter table public.expense_receipts enable row level security;

drop policy if exists expenses_select_season on public.expenses;
create policy expenses_select_season on public.expenses
  for select to authenticated
  using (public.has_season_access(season_id));

drop policy if exists expenses_insert_participant on public.expenses;
create policy expenses_insert_participant on public.expenses
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.has_season_access(season_id)
    and public.is_season_open(season_id)
    and public.is_season_participant(season_id)
  );

drop policy if exists expenses_update_owner_or_admin on public.expenses;
create policy expenses_update_owner_or_admin on public.expenses
  for update to authenticated
  using (
    public.is_season_open(season_id)
    and public.has_season_access(season_id)
    and (created_by = auth.uid() or public.is_family_admin(public.season_family_id(season_id)))
  )
  with check (
    public.is_season_open(season_id)
    and public.has_season_access(season_id)
    and (created_by = auth.uid() or public.is_family_admin(public.season_family_id(season_id)))
  );

drop policy if exists expense_members_select_season on public.expense_members;
create policy expense_members_select_season on public.expense_members
  for select to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id and public.has_season_access(e.season_id)
    )
  );

drop policy if exists expense_members_write_editor on public.expense_members;
create policy expense_members_write_editor on public.expense_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and e.status = 'active'
        and public.is_season_open(e.season_id)
        and (
          e.created_by = auth.uid()
          or public.is_family_admin(public.season_family_id(e.season_id))
        )
    )
  );

drop policy if exists expense_members_update_editor on public.expense_members;
create policy expense_members_update_editor on public.expense_members
  for update to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and e.status = 'active'
        and public.is_season_open(e.season_id)
        and (
          e.created_by = auth.uid()
          or public.is_family_admin(public.season_family_id(e.season_id))
        )
    )
  )
  with check (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and e.status = 'active'
        and public.is_season_open(e.season_id)
        and (
          e.created_by = auth.uid()
          or public.is_family_admin(public.season_family_id(e.season_id))
        )
    )
  );

drop policy if exists expense_members_delete_editor on public.expense_members;
create policy expense_members_delete_editor on public.expense_members
  for delete to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and e.status = 'active'
        and public.is_season_open(e.season_id)
        and (
          e.created_by = auth.uid()
          or public.is_family_admin(public.season_family_id(e.season_id))
        )
    )
  );

drop policy if exists expense_receipts_select_season on public.expense_receipts;
create policy expense_receipts_select_season on public.expense_receipts
  for select to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id and public.has_season_access(e.season_id)
    )
  );

drop policy if exists expense_receipts_insert_editor on public.expense_receipts;
create policy expense_receipts_insert_editor on public.expense_receipts
  for insert to authenticated
  with check (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and e.status = 'active'
        and public.is_season_open(e.season_id)
        and (
          e.created_by = auth.uid()
          or public.is_family_admin(public.season_family_id(e.season_id))
        )
    )
  );

drop policy if exists expense_receipts_delete_editor on public.expense_receipts;
create policy expense_receipts_delete_editor on public.expense_receipts
  for delete to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and public.is_season_open(e.season_id)
        and (
          e.created_by = auth.uid()
          or public.is_family_admin(public.season_family_id(e.season_id))
        )
    )
  );
