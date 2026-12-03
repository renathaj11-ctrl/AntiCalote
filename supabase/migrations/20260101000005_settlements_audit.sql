-- =============================================================================
-- 0005 — Acertos, sugestões e auditoria
-- =============================================================================
-- Separação conceitual (não misturar):
--   1. saldo econômico das despesas   -> season_balances.balance_cents
--   2. saldo após acertos confirmados -> season_balances.net_balance_cents
--   3. transferências pendentes       -> pending_sent/received_cents
--   4. transferências confirmadas     -> sent/received_confirmed_cents
-- Pendente NUNCA quita dívida.
-- =============================================================================

create table if not exists public.settlements (
  id uuid primary key default public.gen_uuid(),
  season_id uuid not null references public.seasons (id) on delete restrict,
  payer_id uuid not null references public.family_members (id) on delete restrict,
  receiver_id uuid not null references public.family_members (id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  status public.settlement_status not null default 'pending',
  created_by uuid not null references public.profiles (id) on delete restrict,
  confirmed_by uuid references public.profiles (id) on delete restrict,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settlements_distinct_parties check (payer_id <> receiver_id),
  constraint settlements_confirmation_consistent check (
    (status = 'confirmed' and confirmed_at is not null and confirmed_by is not null)
    or (status <> 'confirmed')
  )
);

create index if not exists settlements_season_status_idx
  on public.settlements (season_id, status);
create index if not exists settlements_payer_idx on public.settlements (payer_id);
create index if not exists settlements_receiver_idx on public.settlements (receiver_id);

create trigger settlements_set_updated_at
before update on public.settlements
for each row execute function public.set_updated_at();

comment on table public.settlements is
  'Transferências de acerto. Confirmar reduz o saldo; pendente/contestado não alteram o saldo líquido.';

create table if not exists public.settlement_suggestions (
  id uuid primary key default public.gen_uuid(),
  season_id uuid not null references public.seasons (id) on delete restrict,
  version integer not null check (version >= 1),
  status public.suggestion_status not null default 'open',
  generated_at timestamptz not null default now(),
  constraint settlement_suggestions_unique_version unique (season_id, version)
);

create index if not exists settlement_suggestions_season_idx
  on public.settlement_suggestions (season_id, status);

create table if not exists public.settlement_suggestion_items (
  id uuid primary key default public.gen_uuid(),
  suggestion_id uuid not null references public.settlement_suggestions (id) on delete cascade,
  payer_id uuid not null references public.family_members (id) on delete restrict,
  receiver_id uuid not null references public.family_members (id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  constraint settlement_suggestion_items_distinct check (payer_id <> receiver_id)
);

create index if not exists settlement_suggestion_items_suggestion_idx
  on public.settlement_suggestion_items (suggestion_id);

-- -----------------------------------------------------------------------------
-- audit_logs
-- -----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default public.gen_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  user_id uuid references public.profiles (id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  entity_type text not null check (char_length(entity_type) between 1 and 60),
  entity_id uuid not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_family_created_idx
  on public.audit_logs (family_id, created_at desc);
create index if not exists audit_logs_entity_idx
  on public.audit_logs (entity_type, entity_id);
create index if not exists audit_logs_user_idx
  on public.audit_logs (user_id);

comment on table public.audit_logs is
  'Trilha imutável de alterações financeiras e administrativas. Escrita apenas por triggers SECURITY DEFINER.';

-- -----------------------------------------------------------------------------
-- Trigger genérico de auditoria
-- -----------------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_entity_id uuid;
  v_family_id uuid;
  v_season_id uuid;
  v_expense_id uuid;
begin
  if tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_new := null;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
  else
    v_old := null;
    v_new := to_jsonb(new);
  end if;

  v_entity_id := public.safe_uuid(coalesce(v_new ->> 'id', v_old ->> 'id'));
  if v_entity_id is null then
    return null;
  end if;

  v_family_id := public.safe_uuid(coalesce(v_new ->> 'family_id', v_old ->> 'family_id'));
  v_season_id := public.safe_uuid(coalesce(v_new ->> 'season_id', v_old ->> 'season_id'));
  v_expense_id := public.safe_uuid(coalesce(v_new ->> 'expense_id', v_old ->> 'expense_id'));

  if v_season_id is null and v_expense_id is not null then
    select e.season_id into v_season_id
    from public.expenses e
    where e.id = v_expense_id;
  end if;

  if v_family_id is null and v_season_id is not null then
    select s.family_id into v_family_id
    from public.seasons s
    where s.id = v_season_id;
  end if;

  if v_family_id is null then
    return null;
  end if;

  insert into public.audit_logs (
    family_id, user_id, action, entity_type, entity_id, old_data, new_data
  )
  values (
    v_family_id,
    auth.uid(),
    lower(tg_table_name) || '.' || lower(tg_op),
    tg_table_name,
    v_entity_id,
    v_old,
    v_new
  );

  return null;
end;
$$;

revoke all on function public.audit_row_change() from public, anon, authenticated;

-- Triggers de auditoria (apenas onde há impacto financeiro ou administrativo).
drop trigger if exists audit_families on public.families;
create trigger audit_families
after insert or update on public.families
for each row execute function public.audit_row_change();

drop trigger if exists audit_family_members on public.family_members;
create trigger audit_family_members
after insert or update on public.family_members
for each row execute function public.audit_row_change();

drop trigger if exists audit_invitations on public.invitations;
create trigger audit_invitations
after insert or update on public.invitations
for each row execute function public.audit_row_change();

drop trigger if exists audit_seasons on public.seasons;
create trigger audit_seasons
after insert or update on public.seasons
for each row execute function public.audit_row_change();

drop trigger if exists audit_season_members on public.season_members;
create trigger audit_season_members
after insert or update on public.season_members
for each row execute function public.audit_row_change();

drop trigger if exists audit_categories on public.categories;
create trigger audit_categories
after insert or update on public.categories
for each row execute function public.audit_row_change();

drop trigger if exists audit_expense_groups on public.expense_groups;
create trigger audit_expense_groups
after insert or update on public.expense_groups
for each row execute function public.audit_row_change();

drop trigger if exists audit_expenses on public.expenses;
create trigger audit_expenses
after insert or update on public.expenses
for each row execute function public.audit_row_change();

drop trigger if exists audit_expense_members on public.expense_members;
create trigger audit_expense_members
after insert or update or delete on public.expense_members
for each row execute function public.audit_row_change();

drop trigger if exists audit_expense_receipts on public.expense_receipts;
create trigger audit_expense_receipts
after insert or delete on public.expense_receipts
for each row execute function public.audit_row_change();

drop trigger if exists audit_settlements on public.settlements;
create trigger audit_settlements
after insert or update on public.settlements
for each row execute function public.audit_row_change();

-- -----------------------------------------------------------------------------
-- Confirmação de acerto: só o recebedor (ou admin) confirma, e o valor não
-- pode mudar depois de confirmado. O histórico financeiro é imutável.
-- -----------------------------------------------------------------------------
create or replace function public.validate_settlement_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
begin
  if old.status = 'confirmed' then
    if new.amount_cents <> old.amount_cents
       or new.payer_id <> old.payer_id
       or new.receiver_id <> old.receiver_id
       or new.season_id <> old.season_id then
      raise exception 'CONFIRMED_SETTLEMENT_IMMUTABLE'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    new.confirmed_at := coalesce(new.confirmed_at, now());
    new.confirmed_by := coalesce(new.confirmed_by, auth.uid());

    v_family_id := public.season_family_id(new.season_id);

    if new.confirmed_by is distinct from auth.uid()
       and not public.is_family_admin(v_family_id) then
      raise exception 'FORBIDDEN_CONFIRMATION'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists settlements_validate_confirmation on public.settlements;
create trigger settlements_validate_confirmation
before update on public.settlements
for each row execute function public.validate_settlement_confirmation();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.settlements enable row level security;
alter table public.settlement_suggestions enable row level security;
alter table public.settlement_suggestion_items enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists settlements_select_season on public.settlements;
create policy settlements_select_season on public.settlements
  for select to authenticated
  using (public.has_season_access(season_id));

drop policy if exists settlements_insert_participant on public.settlements;
create policy settlements_insert_participant on public.settlements
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_season_open(season_id)
    and public.is_season_participant(season_id)
    and (
      payer_id = public.current_family_member_id(public.season_family_id(season_id))
      or public.is_family_admin(public.season_family_id(season_id))
    )
  );

drop policy if exists settlements_update_parties on public.settlements;
create policy settlements_update_parties on public.settlements
  for update to authenticated
  using (
    public.has_season_access(season_id)
    and (
      receiver_id = public.current_family_member_id(public.season_family_id(season_id))
      or created_by = auth.uid()
      or public.is_family_admin(public.season_family_id(season_id))
    )
  )
  with check (
    public.has_season_access(season_id)
    and (
      receiver_id = public.current_family_member_id(public.season_family_id(season_id))
      or created_by = auth.uid()
      or public.is_family_admin(public.season_family_id(season_id))
    )
  );

drop policy if exists settlement_suggestions_select_member on public.settlement_suggestions;
create policy settlement_suggestions_select_member on public.settlement_suggestions
  for select to authenticated
  using (public.has_season_access(season_id));

drop policy if exists settlement_suggestion_items_select_member on public.settlement_suggestion_items;
create policy settlement_suggestion_items_select_member on public.settlement_suggestion_items
  for select to authenticated
  using (
    exists (
      select 1
      from public.settlement_suggestions ss
      where ss.id = suggestion_id and public.has_season_access(ss.season_id)
    )
  );

-- Auditoria: somente administradores da família leem. Ninguém escreve direto.
drop policy if exists audit_logs_select_admin on public.audit_logs;
create policy audit_logs_select_admin on public.audit_logs
  for select to authenticated
  using (public.is_family_admin(family_id));
