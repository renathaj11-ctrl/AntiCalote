-- =============================================================================
-- 0018 — Representante gerencia membros
-- =============================================================================
-- Regras:
--   * admin (dono) cria representantes e membros;
--   * representante cria membros;
--   * vínculo de usuário já existente segue as mesmas regras (sempre como membro).
--
-- O cadastro de contas novas é feito pela Edge Function `create-family-member`,
-- que usa service_role e aplica as permissões antes de criar o usuário no Auth.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers de autorização
-- -----------------------------------------------------------------------------
create or replace function public.is_family_representative(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.family_members fm
    where fm.family_id = p_family_id
      and fm.user_id = auth.uid()
      and fm.status = 'active'
      and fm.role = 'representative'
  );
$$;

create or replace function public.can_manage_family_members(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_family_admin(p_family_id)
      or public.is_family_representative(p_family_id);
$$;

revoke all on function public.is_family_representative(uuid) from public, anon;
revoke all on function public.can_manage_family_members(uuid) from public, anon;
grant execute on function public.is_family_representative(uuid) to authenticated;
grant execute on function public.can_manage_family_members(uuid) to authenticated;

comment on function public.can_manage_family_members(uuid) is
  'Admin (dono) ou representante ativo: podem cadastrar e vincular membros.';

-- -----------------------------------------------------------------------------
-- add_family_member_by_phone: vincula um usuário já existente no Auth.
-- Representantes também podem vincular, sempre no papel de membro.
-- -----------------------------------------------------------------------------
create or replace function public.add_family_member_by_phone(
  p_family_id uuid,
  p_phone text,
  p_name text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_trimmed text;
  v_digits text;
  v_name text;
  v_user_id uuid;
  v_existing public.family_members;
  v_member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.can_manage_family_members(p_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  v_name := trim(coalesce(p_name, ''));
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'NAME_REQUIRED' using errcode = 'check_violation';
  end if;

  v_trimmed := trim(coalesce(p_phone, ''));
  v_digits := regexp_replace(v_trimmed, '\D', '', 'g');

  if v_digits = '' then
    raise exception 'INVALID_PHONE' using errcode = 'check_violation';
  end if;

  if left(v_trimmed, 1) = '+' then
    if length(v_digits) < 10 or length(v_digits) > 15 then
      raise exception 'INVALID_PHONE' using errcode = 'check_violation';
    end if;
    if left(v_digits, 2) = '55' and (length(v_digits) not in (12, 13) or substr(v_digits, 3, 1) = '0') then
      raise exception 'INVALID_PHONE' using errcode = 'check_violation';
    end if;
  else
    if length(v_digits) in (11, 12) and left(v_digits, 1) = '0' then
      v_digits := substr(v_digits, 2);
    end if;

    if length(v_digits) in (10, 11) then
      if left(v_digits, 1) = '0' then
        raise exception 'INVALID_PHONE' using errcode = 'check_violation';
      end if;
      v_digits := '55' || v_digits;
    elsif length(v_digits) in (12, 13) and left(v_digits, 2) = '55' then
      if substr(v_digits, 3, 1) = '0' then
        raise exception 'INVALID_PHONE' using errcode = 'check_violation';
      end if;
    else
      raise exception 'INVALID_PHONE' using errcode = 'check_violation';
    end if;
  end if;

  select u.id
  into v_user_id
  from auth.users u
  where lower(coalesce(u.email, '')) = v_digits || '@celular.choranopix.app'
     or regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') = v_digits
  order by u.created_at asc
  limit 1;

  if v_user_id is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  insert into public.profiles (id, name)
  values (v_user_id, v_name)
  on conflict (id) do update
  set name = excluded.name;

  select *
  into v_existing
  from public.family_members fm
  where fm.family_id = p_family_id
    and fm.user_id = v_user_id;

  if v_existing.id is not null then
    if v_existing.status = 'active' then
      raise exception 'ALREADY_MEMBER' using errcode = 'unique_violation';
    end if;

    update public.family_members
    set status = 'active', joined_at = now()
    where id = v_existing.id
    returning id into v_member_id;

    return v_member_id;
  end if;

  insert into public.family_members (family_id, user_id, role, status)
  values (p_family_id, v_user_id, 'member', 'active')
  returning id into v_member_id;

  return v_member_id;
end;
$$;

revoke all on function public.add_family_member_by_phone(uuid, text, text) from public, anon;
grant execute on function public.add_family_member_by_phone(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- find_user_id_by_phone: consulta interna do Auth por celular.
-- Exposta apenas para o service_role (usada pela Edge Function de cadastro).
-- -----------------------------------------------------------------------------
create or replace function public.find_user_id_by_phone(p_phone text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_digits text;
begin
  v_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(v_digits) < 10 then
    return null;
  end if;

  return (
    select u.id
    from auth.users u
    where lower(coalesce(u.email, '')) = v_digits || '@celular.choranopix.app'
       or regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') = v_digits
    order by u.created_at asc
    limit 1
  );
end;
$$;

revoke all on function public.find_user_id_by_phone(text) from public, anon, authenticated;
grant execute on function public.find_user_id_by_phone(text) to service_role;

-- -----------------------------------------------------------------------------
-- family_members: representante remove/reativa membros, mas não muda papéis.
-- A guarda abaixo garante a regra mesmo que a chamada venha direto da API.
-- -----------------------------------------------------------------------------
create or replace function public.guard_family_member_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_id uuid;
  v_is_admin boolean;
begin
  if new.family_id <> old.family_id or new.user_id <> old.user_id then
    raise exception 'FAMILY_MEMBER_IDENTITY_IMMUTABLE' using errcode = 'check_violation';
  end if;

  -- auth.uid() nulo = operação do servidor (service_role), que já validou a
  -- permissão na Edge Function antes de chamar o banco.
  if auth.uid() is not null then
    v_is_admin := public.is_family_admin(new.family_id);

    if not v_is_admin and (new.role <> old.role or old.role = 'admin') then
      raise exception 'FORBIDDEN_ROLE' using errcode = 'insufficient_privilege';
    end if;
  end if;

  select f.owner_id into v_owner_id
  from public.families f
  where f.id = new.family_id;

  if v_owner_id = new.user_id then
    if new.status <> 'active' or new.role <> 'admin' then
      raise exception 'OWNER_MUST_REMAIN_ADMIN' using errcode = 'check_violation';
    end if;
  end if;

  if old.status = 'active'
     and old.role = 'admin'
     and (new.status <> 'active' or new.role <> 'admin')
     and v_owner_id is distinct from new.user_id
     and not exists (
       select 1
       from public.family_members fm
       where fm.family_id = new.family_id
         and fm.id <> new.id
         and fm.status = 'active'
         and fm.role = 'admin'
     ) then
    raise exception 'LAST_ADMIN' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_family_member_update() from public, anon, authenticated;

drop trigger if exists family_members_guard_update on public.family_members;
create trigger family_members_guard_update
before update on public.family_members
for each row execute function public.guard_family_member_update();

drop policy if exists family_members_update_admin on public.family_members;
drop policy if exists family_members_update_managers on public.family_members;
create policy family_members_update_managers on public.family_members
  for update to authenticated
  using (public.can_manage_family_members(family_id))
  with check (public.can_manage_family_members(family_id));

-- -----------------------------------------------------------------------------
-- Visibilidade financeira: representante vê os totais de todos os membros,
-- igual ao administrador. Membro comum continua vendo apenas o próprio saldo.
-- -----------------------------------------------------------------------------
create or replace function public.can_view_family_finances(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_family_admin(p_family_id)
      or public.is_family_representative(p_family_id);
$$;

revoke all on function public.can_view_family_finances(uuid) from public, anon;
grant execute on function public.can_view_family_finances(uuid) to authenticated;

create or replace function public.season_balances(p_season_id uuid)
returns table (
  family_member_id uuid,
  paid_cents bigint,
  owed_cents bigint,
  balance_cents bigint,
  sent_confirmed_cents bigint,
  received_confirmed_cents bigint,
  pending_sent_cents bigint,
  pending_received_cents bigint,
  net_balance_cents bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
  v_member_id uuid;
  v_can_see_all boolean;
begin
  select s.family_id into v_family_id from public.seasons s where s.id = p_season_id;

  if v_family_id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_family_member(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  v_can_see_all := public.can_view_family_finances(v_family_id);
  v_member_id := public.current_family_member_id(v_family_id);

  return query
  select b.*
  from public.season_balances_all(p_season_id) b
  where v_can_see_all or b.family_member_id = v_member_id;
end;
$$;

revoke all on function public.season_balances(uuid) from public, anon;
grant execute on function public.season_balances(uuid) to authenticated;

comment on function public.season_balances(uuid) is
  'Saldo por participante. Administrador e representante veem todos; demais membros veem apenas o próprio saldo.';

create or replace function public.settlement_suggestions(p_season_id uuid)
returns table (
  payer_id uuid,
  receiver_id uuid,
  amount_cents bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
  v_member_id uuid;
  v_can_see_all boolean;
  v_creditors uuid[] := '{}';
  v_credits bigint[] := '{}';
  v_debtors uuid[] := '{}';
  v_debts bigint[] := '{}';
  r record;
  i integer := 1;
  j integer := 1;
  v_amount bigint;
  v_creditor_count integer;
  v_debtor_count integer;
begin
  select s.family_id into v_family_id from public.seasons s where s.id = p_season_id;

  if v_family_id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_family_member(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  v_can_see_all := public.can_view_family_finances(v_family_id);
  v_member_id := public.current_family_member_id(v_family_id);

  for r in
    select b.family_member_id, b.net_balance_cents
    from public.season_balances_all(p_season_id) b
    where b.net_balance_cents > 0
    order by b.net_balance_cents desc, b.family_member_id
  loop
    v_creditors := array_append(v_creditors, r.family_member_id);
    v_credits := array_append(v_credits, r.net_balance_cents);
  end loop;

  for r in
    select b.family_member_id, b.net_balance_cents
    from public.season_balances_all(p_season_id) b
    where b.net_balance_cents < 0
    order by b.net_balance_cents asc, b.family_member_id
  loop
    v_debtors := array_append(v_debtors, r.family_member_id);
    v_debts := array_append(v_debts, -r.net_balance_cents);
  end loop;

  v_creditor_count := coalesce(array_length(v_creditors, 1), 0);
  v_debtor_count := coalesce(array_length(v_debtors, 1), 0);

  while i <= v_creditor_count and j <= v_debtor_count loop
    v_amount := least(v_credits[i], v_debts[j]);

    if v_amount > 0 then
      if v_can_see_all or v_debtors[j] = v_member_id then
        payer_id := v_debtors[j];
        receiver_id := v_creditors[i];
        amount_cents := v_amount;
        return next;
      end if;

      v_credits[i] := v_credits[i] - v_amount;
      v_debts[j] := v_debts[j] - v_amount;
    end if;

    if v_credits[i] = 0 then
      i := i + 1;
    end if;
    if v_debts[j] = 0 then
      j := j + 1;
    end if;
  end loop;
end;
$$;

revoke all on function public.settlement_suggestions(uuid) from public, anon;
grant execute on function public.settlement_suggestions(uuid) to authenticated;

drop policy if exists settlements_select_own_or_admin on public.settlements;
create policy settlements_select_own_or_admin on public.settlements
  for select to authenticated
  using (
    public.has_season_access(season_id)
    and (
      public.can_view_family_finances(public.season_family_id(season_id))
      or payer_id = public.current_family_member_id(public.season_family_id(season_id))
      or receiver_id = public.current_family_member_id(public.season_family_id(season_id))
    )
  );
