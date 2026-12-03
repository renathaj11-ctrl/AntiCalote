-- =============================================================================
-- 0015 — RPCs transacionais e histórico da Etapa 3 (Despesas e comprovantes)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Guardas de integridade para updates diretos em expenses
-- -----------------------------------------------------------------------------
create or replace function public.guard_expense_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.season_id <> old.season_id or new.created_by <> old.created_by then
    raise exception 'EXPENSE_IMMUTABLE_FIELDS' using errcode = 'check_violation';
  end if;

  if old.status = 'cancelled' then
    raise exception 'EXPENSE_CANCELLED' using errcode = 'check_violation';
  end if;

  if new.status = 'cancelled' and old.status <> 'cancelled' then
    new.deleted_at := coalesce(new.deleted_at, now());
  end if;

  return new;
end;
$$;

revoke all on function public.guard_expense_update() from public, anon, authenticated;

drop trigger if exists expenses_guard_update on public.expenses;
create trigger expenses_guard_update
before update on public.expenses
for each row execute function public.guard_expense_update();

-- -----------------------------------------------------------------------------
-- Helper interno: valida e insere as partes de uma despesa
-- -----------------------------------------------------------------------------
create or replace function public.insert_expense_shares(
  p_expense_id uuid,
  p_amount_cents bigint,
  p_member_ids uuid[],
  p_share_cents bigint[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_shares_count integer;
  v_distinct_count integer;
  v_min_share bigint;
  v_sum bigint;
begin
  v_count := coalesce(array_length(p_member_ids, 1), 0);
  v_shares_count := coalesce(array_length(p_share_cents, 1), 0);

  if v_count = 0 or v_count <> v_shares_count then
    raise exception 'EXPENSE_REQUIRES_PARTICIPANTS' using errcode = 'check_violation';
  end if;

  select count(distinct m), min(s), coalesce(sum(s), 0)
    into v_distinct_count, v_min_share, v_sum
  from unnest(p_member_ids, p_share_cents) as t(m, s);

  if v_distinct_count <> v_count or exists (select 1 from unnest(p_member_ids) as m where m is null) then
    raise exception 'DUPLICATE_PARTICIPANT' using errcode = 'check_violation';
  end if;

  if v_min_share is null or v_min_share <= 0 then
    raise exception 'INVALID_SHARE' using errcode = 'check_violation';
  end if;

  if v_sum <> p_amount_cents then
    raise exception 'EXPENSE_SHARES_MISMATCH' using errcode = 'check_violation';
  end if;

  insert into public.expense_members (expense_id, family_member_id, share_cents)
  select p_expense_id, t.m, t.s
  from unnest(p_member_ids, p_share_cents) as t(m, s);
end;
$$;

revoke all on function public.insert_expense_shares(uuid, bigint, uuid[], bigint[]) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- create_expense: grava despesa e suas partes no mesmo commit
-- -----------------------------------------------------------------------------
create or replace function public.create_expense(
  p_season_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_category_id uuid default null,
  p_payer_id uuid default null,
  p_purchased_at date default current_date,
  p_notes text default null,
  p_member_ids uuid[] default '{}',
  p_share_cents bigint[] default '{}'
)
returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_expense public.expenses;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.has_season_access(p_season_id) or not public.is_season_participant(p_season_id) then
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

  if p_payer_id is null then
    raise exception 'PAYER_REQUIRED' using errcode = 'check_violation';
  end if;

  insert into public.expenses (
    season_id,
    description,
    amount_cents,
    category_id,
    payer_id,
    created_by,
    purchased_at,
    notes
  )
  values (
    p_season_id,
    v_description,
    p_amount_cents,
    p_category_id,
    p_payer_id,
    auth.uid(),
    coalesce(p_purchased_at, current_date),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_expense;

  perform public.insert_expense_shares(
    v_expense.id,
    p_amount_cents,
    p_member_ids,
    p_share_cents
  );

  return v_expense;
end;
$$;

revoke all on function public.create_expense(uuid, text, bigint, uuid, uuid, date, text, uuid[], bigint[]) from public, anon;
grant execute on function public.create_expense(uuid, text, bigint, uuid, uuid, date, text, uuid[], bigint[]) to authenticated;

-- -----------------------------------------------------------------------------
-- update_expense: atualiza despesa e substitui suas partes atomicamente
-- -----------------------------------------------------------------------------
create or replace function public.update_expense(
  p_expense_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_category_id uuid default null,
  p_payer_id uuid default null,
  p_purchased_at date default current_date,
  p_notes text default null,
  p_member_ids uuid[] default '{}',
  p_share_cents bigint[] default '{}'
)
returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.expenses;
  v_family_id uuid;
  v_description text;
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

  v_family_id := public.season_family_id(v_existing.season_id);

  if v_existing.created_by <> auth.uid() and not public.is_family_admin(v_family_id) then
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

  if p_payer_id is null then
    raise exception 'PAYER_REQUIRED' using errcode = 'check_violation';
  end if;

  delete from public.expense_members where expense_id = p_expense_id;

  update public.expenses
  set
    description = v_description,
    amount_cents = p_amount_cents,
    category_id = p_category_id,
    payer_id = p_payer_id,
    purchased_at = coalesce(p_purchased_at, v_existing.purchased_at),
    notes = nullif(trim(coalesce(p_notes, '')), '')
  where id = p_expense_id
  returning * into v_updated;

  perform public.insert_expense_shares(
    p_expense_id,
    p_amount_cents,
    p_member_ids,
    p_share_cents
  );

  return v_updated;
end;
$$;

revoke all on function public.update_expense(uuid, text, bigint, uuid, uuid, date, text, uuid[], bigint[]) from public, anon;
grant execute on function public.update_expense(uuid, text, bigint, uuid, uuid, date, text, uuid[], bigint[]) to authenticated;

-- -----------------------------------------------------------------------------
-- cancel_expense: cancelamento lógico auditado (nunca exclui fisicamente)
-- -----------------------------------------------------------------------------
create or replace function public.cancel_expense(p_expense_id uuid)
returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.expenses;
  v_family_id uuid;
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

  v_family_id := public.season_family_id(v_existing.season_id);

  if v_existing.created_by <> auth.uid() and not public.is_family_admin(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if v_existing.status <> 'active' then
    raise exception 'EXPENSE_CANCELLED' using errcode = 'check_violation';
  end if;

  if not public.is_season_open(v_existing.season_id) then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  update public.expenses
  set status = 'cancelled', deleted_at = now()
  where id = p_expense_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.cancel_expense(uuid) from public, anon;
grant execute on function public.cancel_expense(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- attach_expense_receipt / delete_expense_receipt
-- -----------------------------------------------------------------------------
create or replace function public.attach_expense_receipt(
  p_expense_id uuid,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_file_size bigint
)
returns public.expense_receipts
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.expenses;
  v_family_id uuid;
  v_receipt public.expense_receipts;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_existing
  from public.expenses
  where id = p_expense_id;

  if v_existing.id is null then
    raise exception 'EXPENSE_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  v_family_id := public.season_family_id(v_existing.season_id);

  if v_existing.created_by <> auth.uid() and not public.is_family_admin(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if v_existing.status <> 'active' then
    raise exception 'EXPENSE_CANCELLED' using errcode = 'check_violation';
  end if;

  if not public.is_season_open(v_existing.season_id) then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  if p_storage_path is null or left(p_storage_path, 37) <> (v_family_id::text || '/') then
    raise exception 'INVALID_RECEIPT_PATH' using errcode = 'check_violation';
  end if;

  insert into public.expense_receipts (
    expense_id, storage_path, file_name, mime_type, file_size
  )
  values (
    p_expense_id,
    trim(p_storage_path),
    left(trim(coalesce(p_file_name, 'comprovante')), 255),
    p_mime_type,
    p_file_size
  )
  returning * into v_receipt;

  return v_receipt;
end;
$$;

revoke all on function public.attach_expense_receipt(uuid, text, text, text, bigint) from public, anon;
grant execute on function public.attach_expense_receipt(uuid, text, text, text, bigint) to authenticated;

create or replace function public.delete_expense_receipt(p_receipt_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_receipt public.expense_receipts;
  v_expense public.expenses;
  v_family_id uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_receipt
  from public.expense_receipts
  where id = p_receipt_id;

  if v_receipt.id is null then
    raise exception 'RECEIPT_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select * into v_expense
  from public.expenses
  where id = v_receipt.expense_id;

  v_family_id := public.season_family_id(v_expense.season_id);

  if v_expense.created_by <> auth.uid() and not public.is_family_admin(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if v_expense.status <> 'active' then
    raise exception 'EXPENSE_CANCELLED' using errcode = 'check_violation';
  end if;

  if not public.is_season_open(v_expense.season_id) then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  delete from public.expense_receipts where id = p_receipt_id;
  return v_receipt.storage_path;
end;
$$;

revoke all on function public.delete_expense_receipt(uuid) from public, anon;
grant execute on function public.delete_expense_receipt(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- expense_history: histórico de alterações de uma despesa para participantes
-- -----------------------------------------------------------------------------
create or replace function public.expense_history(p_expense_id uuid)
returns table (
  id uuid,
  action text,
  actor_name text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_season_id uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select e.season_id into v_season_id
  from public.expenses e
  where e.id = p_expense_id;

  if v_season_id is null then
    raise exception 'EXPENSE_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.has_season_access(v_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    al.id,
    al.action,
    coalesce(p.name, 'Sistema'),
    al.old_data,
    al.new_data,
    al.created_at
  from public.audit_logs al
  left join public.profiles p on p.id = al.user_id
  where al.entity_type = 'expenses'
    and al.entity_id = p_expense_id
  order by al.created_at desc;
end;
$$;

revoke all on function public.expense_history(uuid) from public, anon;
grant execute on function public.expense_history(uuid) to authenticated;
