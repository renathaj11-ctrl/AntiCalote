-- =============================================================================
-- 0019 — Temporadas compartilhadas por famílias
-- =============================================================================
-- Mudança de modelo:
--   * antes: a temporada pertencia a UMA família e a despesa era dividida por
--     pessoa (expense_members);
--   * agora: a temporada reúne VÁRIAS famílias e a despesa é dividida pela
--     cota de cada família (expense_family_shares), sempre em partes iguais.
--
-- Cada família é representada por seu representante/admin, que é quem faz o
-- acerto (PIX) no fechamento. O saldo oficial passa a ser por família.
--
-- Compatibilidade: as tabelas e RPCs antigas (season_members, expense_members,
-- season_balances, create_expense com partes por pessoa) continuam existindo
-- para histórico e para os testes de integridade. O app novo usa as RPCs
-- `*_family_*` e as tabelas novas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Famílias participantes da temporada
-- -----------------------------------------------------------------------------
create table if not exists public.season_families (
  id uuid primary key default public.gen_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete restrict,
  status public.season_member_status not null default 'active',
  joined_at timestamptz not null default now(),
  constraint season_families_unique unique (season_id, family_id)
);

create index if not exists season_families_season_status_idx
  on public.season_families (season_id, status);
create index if not exists season_families_family_idx
  on public.season_families (family_id);

comment on table public.season_families is
  'Famílias que rateiam uma temporada. A divisão das despesas é feita por família.';

-- Toda temporada criada diretamente (inclusive por RPC antiga) garante a
-- família organizadora como participante.
create or replace function public.ensure_season_organizer_family()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.season_families (season_id, family_id, status)
  values (new.id, new.family_id, 'active'::public.season_member_status)
  on conflict (season_id, family_id) do nothing;

  return new;
end;
$$;

revoke all on function public.ensure_season_organizer_family() from public, anon, authenticated;

drop trigger if exists seasons_ensure_organizer_family on public.seasons;
create trigger seasons_ensure_organizer_family
after insert on public.seasons
for each row execute function public.ensure_season_organizer_family();

-- Backfill de temporadas e participantes antigos.
insert into public.season_families (season_id, family_id, status)
select distinct s.id, s.family_id, 'active'::public.season_member_status
from public.seasons s
on conflict (season_id, family_id) do nothing;

insert into public.season_families (season_id, family_id, status)
select distinct sm.season_id, fm.family_id, 'active'::public.season_member_status
from public.season_members sm
join public.family_members fm on fm.id = sm.family_member_id
on conflict (season_id, family_id) do nothing;

-- -----------------------------------------------------------------------------
-- Família pagadora da despesa
-- -----------------------------------------------------------------------------
alter table public.expenses
  add column if not exists payer_family_id uuid references public.families (id) on delete restrict;

-- O guard de update bloqueia alterações em despesas canceladas. O backfill é
-- administrativo (não é edição de usuário), então desliga o trigger só neste
-- trecho; a migration inteira roda em uma transação.
alter table public.expenses disable trigger expenses_guard_update;

update public.expenses e
set payer_family_id = fm.family_id
from public.family_members fm
where fm.id = e.payer_id
  and e.payer_family_id is null;

alter table public.expenses enable trigger expenses_guard_update;

create index if not exists expenses_payer_family_idx
  on public.expenses (payer_family_id);

-- -----------------------------------------------------------------------------
-- Cota de cada família por despesa
-- -----------------------------------------------------------------------------
create table if not exists public.expense_family_shares (
  id uuid primary key default public.gen_uuid(),
  expense_id uuid not null references public.expenses (id) on delete restrict,
  family_id uuid not null references public.families (id) on delete restrict,
  share_cents bigint not null check (share_cents > 0),
  created_at timestamptz not null default now(),
  constraint expense_family_shares_unique unique (expense_id, family_id)
);

create index if not exists expense_family_shares_expense_idx
  on public.expense_family_shares (expense_id);
create index if not exists expense_family_shares_family_idx
  on public.expense_family_shares (family_id);

comment on table public.expense_family_shares is
  'Quanto cada família deve em cada despesa. Soma sempre igual ao valor da despesa.';

-- Backfill a partir das partes por pessoa.
insert into public.expense_family_shares (expense_id, family_id, share_cents)
select em.expense_id, fm.family_id, sum(em.share_cents)::bigint
from public.expense_members em
join public.family_members fm on fm.id = em.family_member_id
group by em.expense_id, fm.family_id
on conflict (expense_id, family_id) do nothing;

-- O antigo invariante por membro continua válido para despesas legadas, mas o
-- update por valor precisa considerar as cotas por família a partir de agora.
drop trigger if exists expenses_amount_total on public.expenses;

create or replace function public.validate_expense_family_share_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season_id uuid;
begin
  select e.season_id into v_season_id
  from public.expenses e
  where e.id = new.expense_id;

  if v_season_id is null then
    raise exception 'EXPENSE_NOT_FOUND: %', new.expense_id using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
    from public.season_families sf
    where sf.season_id = v_season_id
      and sf.family_id = new.family_id
      and sf.status = 'active'
  ) then
    raise exception 'FAMILY_NOT_IN_SEASON: % não participa da temporada %',
      new.family_id, v_season_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_expense_family_share_row() from public, anon, authenticated;

drop trigger if exists expense_family_shares_validate_row on public.expense_family_shares;
create trigger expense_family_shares_validate_row
before insert or update of expense_id, family_id on public.expense_family_shares
for each row execute function public.validate_expense_family_share_row();

create or replace function public.check_expense_family_share_total()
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

  select coalesce(sum(efs.share_cents), 0) into v_sum
  from public.expense_family_shares efs
  where efs.expense_id = v_expense_id;

  if v_sum = 0 then
    -- Despesa legada (rateio por pessoa): validada pelo trigger por membro.
    return null;
  end if;

  if v_sum <> v_amount then
    raise exception 'EXPENSE_SHARES_MISMATCH: cotas somam % centavos, despesa vale % centavos',
      v_sum, v_amount
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

revoke all on function public.check_expense_family_share_total() from public, anon, authenticated;

drop trigger if exists expense_family_shares_total on public.expense_family_shares;
create constraint trigger expense_family_shares_total
after insert or update or delete on public.expense_family_shares
deferrable initially deferred
for each row execute function public.check_expense_family_share_total();

-- Redefine o trigger que existia em expenses para validar as cotas por família.
create or replace function public.validate_expense_family_amount()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sum bigint;
begin
  select coalesce(sum(efs.share_cents), 0) into v_sum
  from public.expense_family_shares efs
  where efs.expense_id = new.id;

  if v_sum = 0 then
    return null;
  end if;

  if v_sum <> new.amount_cents then
    raise exception 'EXPENSE_SHARES_MISMATCH: cotas somam % centavos, despesa vale % centavos',
      v_sum, new.amount_cents
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

revoke all on function public.validate_expense_family_amount() from public, anon, authenticated;

drop trigger if exists expenses_family_amount_total on public.expenses;
create constraint trigger expenses_family_amount_total
after update of amount_cents on public.expenses
deferrable initially deferred
for each row execute function public.validate_expense_family_amount();

-- -----------------------------------------------------------------------------
-- Acertos passam a ser entre famílias (as colunas antigas ficam para histórico)
-- -----------------------------------------------------------------------------
alter table public.settlements
  add column if not exists payer_family_id uuid references public.families (id) on delete restrict;
alter table public.settlements
  add column if not exists receiver_family_id uuid references public.families (id) on delete restrict;

update public.settlements st
set payer_family_id = fm.family_id
from public.family_members fm
where fm.id = st.payer_id
  and st.payer_family_id is null;

update public.settlements st
set receiver_family_id = fm.family_id
from public.family_members fm
where fm.id = st.receiver_id
  and st.receiver_family_id is null;

alter table public.settlements alter column payer_id drop not null;
alter table public.settlements alter column receiver_id drop not null;

alter table public.settlements drop constraint if exists settlements_distinct_parties;
alter table public.settlements drop constraint if exists settlements_distinct_families;
alter table public.settlements add constraint settlements_distinct_families check (
  payer_family_id is null
  or receiver_family_id is null
  or payer_family_id <> receiver_family_id
);

create index if not exists settlements_payer_family_idx
  on public.settlements (payer_family_id);
create index if not exists settlements_receiver_family_idx
  on public.settlements (receiver_family_id);

-- -----------------------------------------------------------------------------
-- Helpers de autorização
-- -----------------------------------------------------------------------------
create or replace function public.current_family_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select fm.family_id
  from public.family_members fm
  where fm.user_id = auth.uid()
    and fm.status = 'active'
  order by fm.joined_at, fm.id
  limit 1;
$$;

create or replace function public.has_season_access(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_family_member(public.season_family_id(p_season_id))
      or exists (
        select 1
        from public.season_families sf
        join public.family_members fm
          on fm.family_id = sf.family_id
         and fm.user_id = auth.uid()
         and fm.status = 'active'
        where sf.season_id = p_season_id
          and sf.status = 'active'
      );
$$;

create or replace function public.is_season_participant(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_season_access(p_season_id);
$$;

create or replace function public.is_season_organizer(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_family_admin(public.season_family_id(p_season_id));
$$;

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
    from public.family_members fm
    join public.season_families sf
      on sf.family_id = fm.family_id
     and sf.season_id = p_season_id
     and sf.status = 'active'
    where fm.id = p_family_member_id
      and fm.status = 'active'
  ) then
    raise exception 'MEMBER_NOT_IN_SEASON: % não pertence a uma família da temporada %',
      p_family_member_id, p_season_id
      using errcode = 'check_violation';
  end if;
end;
$$;

/** Representante ativo da família (representante > admin > membro mais antigo). */
create or replace function public.family_representative_member_id(p_family_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select fm.id
  from public.family_members fm
  where fm.family_id = p_family_id
    and fm.status = 'active'
  order by
    case fm.role
      when 'representative' then 0
      when 'admin' then 1
      else 2
    end,
    fm.joined_at,
    fm.id
  limit 1;
$$;

revoke all on function public.current_family_id() from public, anon;
revoke all on function public.is_season_organizer(uuid) from public, anon;
revoke all on function public.family_representative_member_id(uuid) from public, anon;

grant execute on function public.current_family_id() to authenticated;
grant execute on function public.is_season_organizer(uuid) to authenticated;
grant execute on function public.family_representative_member_id(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Categoria da despesa pode ser de qualquer família participante (ou global).
-- -----------------------------------------------------------------------------
create or replace function public.validate_expense_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.seasons s where s.id = new.season_id) then
    raise exception 'SEASON_NOT_FOUND: %', new.season_id using errcode = 'check_violation';
  end if;

  perform public.assert_season_member(new.season_id, new.payer_id);

  if new.payer_family_id is not null then
    if not exists (
      select 1
      from public.family_members fm
      where fm.id = new.payer_id
        and fm.family_id = new.payer_family_id
    ) then
      raise exception 'PAYER_FAMILY_MISMATCH: % não é a família do pagador %',
        new.payer_family_id, new.payer_id
        using errcode = 'check_violation';
    end if;

    if not exists (
      select 1
      from public.season_families sf
      where sf.season_id = new.season_id
        and sf.family_id = new.payer_family_id
        and sf.status = 'active'
    ) then
      raise exception 'PAYER_FAMILY_NOT_IN_SEASON: %', new.payer_family_id
        using errcode = 'check_violation';
    end if;
  end if;

  if new.category_id is not null then
    if not exists (
      select 1
      from public.categories c
      where c.id = new.category_id
        and (
          c.family_id is null
          or exists (
            select 1
            from public.season_families sf
            where sf.season_id = new.season_id
              and sf.family_id = c.family_id
              and sf.status = 'active'
          )
        )
    ) then
      raise exception 'CATEGORY_NOT_IN_SEASON: %', new.category_id using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Confirmação de acerto por família
-- -----------------------------------------------------------------------------
create or replace function public.validate_settlement_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'confirmed' then
    if new.amount_cents <> old.amount_cents
       or new.payer_family_id is distinct from old.payer_family_id
       or new.receiver_family_id is distinct from old.receiver_family_id
       or new.season_id <> old.season_id then
      raise exception 'CONFIRMED_SETTLEMENT_IMMUTABLE'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    new.confirmed_at := coalesce(new.confirmed_at, now());
    new.confirmed_by := coalesce(new.confirmed_by, auth.uid());

    if new.confirmed_by is distinct from auth.uid()
       and coalesce(public.can_manage_family_members(new.receiver_family_id), false) is false
       and not public.is_season_organizer(new.season_id)
       and not public.is_family_admin(public.season_family_id(new.season_id)) then
      raise exception 'FORBIDDEN_CONFIRMATION'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.season_families enable row level security;
alter table public.expense_family_shares enable row level security;

drop policy if exists season_families_select_member on public.season_families;
create policy season_families_select_member on public.season_families
  for select to authenticated
  using (public.has_season_access(season_id));

drop policy if exists season_families_write_organizer on public.season_families;
create policy season_families_write_organizer on public.season_families
  for all to authenticated
  using (public.is_season_organizer(season_id))
  with check (public.is_season_organizer(season_id));

drop policy if exists expense_family_shares_select_season on public.expense_family_shares;
create policy expense_family_shares_select_season on public.expense_family_shares
  for select to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id and public.has_season_access(e.season_id)
    )
  );

-- Temporadas: leitura para todas as famílias participantes; escrita do organizador.
drop policy if exists seasons_select_member on public.seasons;
create policy seasons_select_member on public.seasons
  for select to authenticated
  using (public.has_season_access(id));

drop policy if exists seasons_update_admin on public.seasons;
create policy seasons_update_admin on public.seasons
  for update to authenticated
  using (public.is_season_organizer(id))
  with check (public.is_season_organizer(id));

-- Despesas/comprovantes: criador ou organizador.
drop policy if exists expenses_update_owner_or_admin on public.expenses;
create policy expenses_update_owner_or_admin on public.expenses
  for update to authenticated
  using (
    public.is_season_open(season_id)
    and public.has_season_access(season_id)
    and (created_by = auth.uid() or public.is_season_organizer(season_id))
  )
  with check (
    public.is_season_open(season_id)
    and public.has_season_access(season_id)
    and (created_by = auth.uid() or public.is_season_organizer(season_id))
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
        and (e.created_by = auth.uid() or public.is_season_organizer(e.season_id))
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
        and (e.created_by = auth.uid() or public.is_season_organizer(e.season_id))
    )
  );

-- Acertos: famílias envolvidas enxergam; gestor da família pagadora registra;
-- gestor da família recebedora confirma.
drop policy if exists settlements_select_own_or_admin on public.settlements;
create policy settlements_select_own_or_admin on public.settlements
  for select to authenticated
  using (
    public.has_season_access(season_id)
    and (
      public.is_season_organizer(season_id)
      or public.current_family_id() in (payer_family_id, receiver_family_id)
      or (
        payer_family_id is null
        and receiver_family_id is null
        and (
          public.is_family_admin(public.season_family_id(season_id))
          or payer_id = public.current_family_member_id(public.season_family_id(season_id))
          or receiver_id = public.current_family_member_id(public.season_family_id(season_id))
        )
      )
    )
  );

drop policy if exists settlements_insert_participant on public.settlements;
create policy settlements_insert_participant on public.settlements
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_season_open(season_id)
    and public.is_season_participant(season_id)
    and (
      (
        payer_family_id is null
        and receiver_family_id is null
        and (
          payer_id = public.current_family_member_id(public.season_family_id(season_id))
          or public.is_family_admin(public.season_family_id(season_id))
        )
      )
      or (
        payer_family_id is not null
        and receiver_family_id is not null
        and payer_family_id <> receiver_family_id
        and exists (
          select 1 from public.season_families sf
          where sf.season_id = season_id
            and sf.family_id = payer_family_id
            and sf.status = 'active'
        )
        and exists (
          select 1 from public.season_families sf
          where sf.season_id = season_id
            and sf.family_id = receiver_family_id
            and sf.status = 'active'
        )
        and (
          public.can_manage_family_members(payer_family_id)
          or public.is_season_organizer(season_id)
        )
      )
    )
  );

drop policy if exists settlements_update_parties on public.settlements;
create policy settlements_update_parties on public.settlements
  for update to authenticated
  using (
    public.has_season_access(season_id)
    and (
      public.is_season_organizer(season_id)
      or public.can_manage_family_members(receiver_family_id)
      or public.can_manage_family_members(payer_family_id)
      or created_by = auth.uid()
      or (
        payer_family_id is null
        and receiver_family_id is null
        and (
          receiver_id = public.current_family_member_id(public.season_family_id(season_id))
          or public.is_family_admin(public.season_family_id(season_id))
        )
      )
    )
  )
  with check (
    public.has_season_access(season_id)
    and (
      public.is_season_organizer(season_id)
      or public.can_manage_family_members(receiver_family_id)
      or public.can_manage_family_members(payer_family_id)
      or created_by = auth.uid()
      or (
        payer_family_id is null
        and receiver_family_id is null
        and (
          receiver_id = public.current_family_member_id(public.season_family_id(season_id))
          or public.is_family_admin(public.season_family_id(season_id))
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- Diretório de famílias (para escolher as participantes da temporada)
-- -----------------------------------------------------------------------------
create or replace function public.list_family_directory()
returns table (
  id uuid,
  name text,
  representative_name text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    f.id,
    f.name,
    coalesce(
      (
        select p.name
        from public.family_members fm
        join public.profiles p on p.id = fm.user_id
        where fm.id = public.family_representative_member_id(f.id)
      ),
      '—'
    )
  from public.families f
  order by lower(f.name);
end;
$$;

revoke all on function public.list_family_directory() from public, anon;
grant execute on function public.list_family_directory() to authenticated;

-- -----------------------------------------------------------------------------
-- Visão das famílias de uma temporada (uma única chamada para a UI)
-- -----------------------------------------------------------------------------
create or replace function public.season_families_overview(p_season_id uuid)
returns table (
  family_id uuid,
  family_name text,
  status public.season_member_status,
  joined_at timestamptz,
  member_count integer,
  representative_name text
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
    sf.family_id,
    f.name,
    sf.status,
    sf.joined_at,
    (
      select count(*)::integer
      from public.family_members fm
      where fm.family_id = sf.family_id
        and fm.status = 'active'
    ),
    coalesce(
      (
        select p.name
        from public.family_members fm
        join public.profiles p on p.id = fm.user_id
        where fm.id = public.family_representative_member_id(sf.family_id)
      ),
      '—'
    )
  from public.season_families sf
  join public.families f on f.id = sf.family_id
  where sf.season_id = p_season_id
  order by sf.status, lower(f.name);
end;
$$;

revoke all on function public.season_families_overview(uuid) from public, anon;
grant execute on function public.season_families_overview(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- create_season_with_families
-- -----------------------------------------------------------------------------
create or replace function public.create_season_with_families(
  p_name text,
  p_description text,
  p_start_date date,
  p_end_date date,
  p_status public.season_status,
  p_family_ids uuid[]
)
returns public.seasons
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
  v_season public.seasons;
  v_requested uuid[];
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  v_family_id := public.current_family_id();
  if v_family_id is null or not public.can_manage_family_members(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  select array_agg(distinct x) into v_requested from unnest(p_family_ids) as x;

  if v_requested is null or array_length(v_requested, 1) = 0 then
    raise exception 'SEASON_REQUIRES_FAMILIES' using errcode = 'check_violation';
  end if;

  if not (v_family_id = any (v_requested)) then
    raise exception 'OWN_FAMILY_REQUIRED' using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from unnest(v_requested) as requested(id)
    left join public.families f on f.id = requested.id
    where f.id is null
  ) then
    raise exception 'INVALID_FAMILY' using errcode = 'check_violation';
  end if;

  insert into public.seasons (family_id, name, description, start_date, end_date, status)
  values (
    v_family_id,
    trim(p_name),
    p_description,
    coalesce(p_start_date, current_date),
    p_end_date,
    coalesce(p_status, 'planned')
  )
  returning * into v_season;

  insert into public.season_families (season_id, family_id, status)
  select v_season.id, requested.id, 'active'::public.season_member_status
  from unnest(v_requested) as requested(id)
  on conflict (season_id, family_id) do update set status = 'active';

  return v_season;
end;
$$;

revoke all on function public.create_season_with_families(text, text, date, date, public.season_status, uuid[])
  from public, anon;
grant execute on function public.create_season_with_families(text, text, date, date, public.season_status, uuid[])
  to authenticated;

-- -----------------------------------------------------------------------------
-- update_season_with_families
-- -----------------------------------------------------------------------------
create or replace function public.update_season_with_families(
  p_season_id uuid,
  p_name text,
  p_description text,
  p_start_date date,
  p_end_date date,
  p_status public.season_status,
  p_family_ids uuid[] default null
)
returns public.seasons
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season public.seasons;
  v_current uuid[];
  v_requested uuid[];
begin
  if not public.is_season_organizer(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if p_family_ids is not null then
    select array_agg(distinct x) into v_requested from unnest(p_family_ids) as x;

    if v_requested is null or array_length(v_requested, 1) = 0 then
      raise exception 'SEASON_REQUIRES_FAMILIES' using errcode = 'check_violation';
    end if;

    if exists (
      select 1
      from unnest(v_requested) as requested(id)
      left join public.families f on f.id = requested.id
      where f.id is null
    ) then
      raise exception 'INVALID_FAMILY' using errcode = 'check_violation';
    end if;

    select array_agg(distinct sf.family_id)
      into v_current
    from public.season_families sf
    where sf.season_id = p_season_id
      and sf.status = 'active';

    if (v_current is null or not (v_current @> v_requested and v_current <@ v_requested)) then
      if exists (
        select 1 from public.expenses e
        where e.season_id = p_season_id
          and e.status = 'active'
      ) then
        raise exception 'SEASON_FAMILIES_LOCKED'
          using errcode = 'check_violation';
      end if;

      update public.season_families
      set status = 'removed'
      where season_id = p_season_id
        and status = 'active'
        and family_id <> all (v_requested);

      insert into public.season_families (season_id, family_id, status)
      select p_season_id, requested.id, 'active'::public.season_member_status
      from unnest(v_requested) as requested(id)
      on conflict (season_id, family_id) do update set status = 'active';
    end if;
  end if;

  update public.seasons
  set name = trim(p_name),
      description = p_description,
      start_date = coalesce(p_start_date, start_date),
      end_date = p_end_date,
      status = coalesce(p_status, status)
  where id = p_season_id
  returning * into v_season;

  return v_season;
end;
$$;

revoke all on function public.update_season_with_families(uuid, text, text, date, date, public.season_status, uuid[])
  from public, anon;
grant execute on function public.update_season_with_families(uuid, text, text, date, date, public.season_status, uuid[])
  to authenticated;

-- -----------------------------------------------------------------------------
-- set_season_families
-- -----------------------------------------------------------------------------
create or replace function public.set_season_families(
  p_season_id uuid,
  p_family_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_requested uuid[];
  v_status public.season_status;
  v_active integer;
begin
  select s.status into v_status from public.seasons s where s.id = p_season_id;

  if v_status is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_season_organizer(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  if v_status = 'closed' then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from public.expenses e
    where e.season_id = p_season_id
      and e.status = 'active'
  ) then
    raise exception 'SEASON_FAMILIES_LOCKED' using errcode = 'check_violation';
  end if;

  select array_agg(distinct x) into v_requested from unnest(p_family_ids) as x;

  if v_requested is null or array_length(v_requested, 1) = 0 then
    raise exception 'SEASON_REQUIRES_FAMILIES' using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from unnest(v_requested) as requested(id)
    left join public.families f on f.id = requested.id
    where f.id is null
  ) then
    raise exception 'INVALID_FAMILY' using errcode = 'check_violation';
  end if;

  update public.season_families
  set status = 'removed'
  where season_id = p_season_id
    and status = 'active'
    and family_id <> all (v_requested);

  insert into public.season_families (season_id, family_id, status)
  select p_season_id, requested.id, 'active'::public.season_member_status
  from unnest(v_requested) as requested(id)
  on conflict (season_id, family_id) do update set status = 'active';

  select count(*)::integer into v_active
  from public.season_families
  where season_id = p_season_id
    and status = 'active';

  return v_active;
end;
$$;

revoke all on function public.set_season_families(uuid, uuid[]) from public, anon;
grant execute on function public.set_season_families(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Divisão igualitária por família
-- -----------------------------------------------------------------------------
create or replace function public.insert_expense_family_shares(
  p_expense_id uuid,
  p_amount_cents bigint,
  p_season_id uuid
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
  select array_agg(sf.family_id order by sf.family_id)
    into v_families
  from public.season_families sf
  where sf.season_id = p_season_id
    and sf.status = 'active';

  v_count := coalesce(array_length(v_families, 1), 0);

  if v_count = 0 then
    raise exception 'SEASON_REQUIRES_FAMILIES' using errcode = 'check_violation';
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

revoke all on function public.insert_expense_family_shares(uuid, bigint, uuid)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- create_family_expense
-- -----------------------------------------------------------------------------
create or replace function public.create_family_expense(
  p_season_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_category_id uuid default null,
  p_payer_family_id uuid default null,
  p_purchased_at date default current_date,
  p_notes text default null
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
    notes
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
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_expense;

  perform public.insert_expense_family_shares(v_expense.id, p_amount_cents, p_season_id);

  return v_expense;
end;
$$;

revoke all on function public.create_family_expense(uuid, text, bigint, uuid, uuid, date, text)
  from public, anon;
grant execute on function public.create_family_expense(uuid, text, bigint, uuid, uuid, date, text)
  to authenticated;

-- -----------------------------------------------------------------------------
-- update_family_expense
-- -----------------------------------------------------------------------------
create or replace function public.update_family_expense(
  p_expense_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_category_id uuid default null,
  p_payer_family_id uuid default null,
  p_purchased_at date default current_date,
  p_notes text default null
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
      notes = nullif(trim(coalesce(p_notes, '')), '')
  where id = p_expense_id
  returning * into v_updated;

  perform public.insert_expense_family_shares(p_expense_id, p_amount_cents, v_existing.season_id);

  return v_updated;
end;
$$;

revoke all on function public.update_family_expense(uuid, text, bigint, uuid, uuid, date, text)
  from public, anon;
grant execute on function public.update_family_expense(uuid, text, bigint, uuid, uuid, date, text)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Saldos por família
-- -----------------------------------------------------------------------------
create or replace function public.season_family_balances(p_season_id uuid)
returns table (
  family_id uuid,
  family_name text,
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
begin
  if not public.has_season_access(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  return query
  with active_expenses as (
    select e.id, e.payer_id, e.amount_cents
    from public.expenses e
    where e.season_id = p_season_id
      and e.status = 'active'
  ),
  paid as (
    select fm.family_id, sum(ae.amount_cents)::bigint as cents
    from active_expenses ae
    join public.family_members fm on fm.id = ae.payer_id
    group by fm.family_id
  ),
  owed as (
    select efs.family_id, sum(efs.share_cents)::bigint as cents
    from public.expense_family_shares efs
    join active_expenses ae on ae.id = efs.expense_id
    group by efs.family_id
  ),
  sent as (
    select st.payer_family_id as family_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id
      and st.status = 'confirmed'
    group by st.payer_family_id
  ),
  received as (
    select st.receiver_family_id as family_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id
      and st.status = 'confirmed'
    group by st.receiver_family_id
  ),
  pending_sent as (
    select st.payer_family_id as family_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id
      and st.status in ('pending', 'contested')
    group by st.payer_family_id
  ),
  pending_received as (
    select st.receiver_family_id as family_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id
      and st.status in ('pending', 'contested')
    group by st.receiver_family_id
  )
  select
    sf.family_id,
    f.name,
    coalesce(paid.cents, 0)::bigint,
    coalesce(owed.cents, 0)::bigint,
    (coalesce(paid.cents, 0) - coalesce(owed.cents, 0))::bigint,
    coalesce(sent.cents, 0)::bigint,
    coalesce(received.cents, 0)::bigint,
    coalesce(pending_sent.cents, 0)::bigint,
    coalesce(pending_received.cents, 0)::bigint,
    (
      coalesce(paid.cents, 0) - coalesce(owed.cents, 0)
      + coalesce(sent.cents, 0) - coalesce(received.cents, 0)
    )::bigint
  from public.season_families sf
  join public.families f on f.id = sf.family_id
  left join paid on paid.family_id = sf.family_id
  left join owed on owed.family_id = sf.family_id
  left join sent on sent.family_id = sf.family_id
  left join received on received.family_id = sf.family_id
  left join pending_sent on pending_sent.family_id = sf.family_id
  left join pending_received on pending_received.family_id = sf.family_id
  where sf.season_id = p_season_id
    and sf.status = 'active'
  order by lower(f.name), sf.family_id;
end;
$$;

revoke all on function public.season_family_balances(uuid) from public, anon;
grant execute on function public.season_family_balances(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Sugestões de acerto entre famílias
-- -----------------------------------------------------------------------------
create or replace function public.season_family_settlement_suggestions(p_season_id uuid)
returns table (
  payer_family_id uuid,
  receiver_family_id uuid,
  amount_cents bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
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
  if not public.has_season_access(p_season_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  for r in
    select b.family_id, b.net_balance_cents
    from public.season_family_balances(p_season_id) b
    where b.net_balance_cents > 0
    order by b.net_balance_cents desc, b.family_id
  loop
    v_creditors := array_append(v_creditors, r.family_id);
    v_credits := array_append(v_credits, r.net_balance_cents);
  end loop;

  for r in
    select b.family_id, b.net_balance_cents
    from public.season_family_balances(p_season_id) b
    where b.net_balance_cents < 0
    order by b.net_balance_cents asc, b.family_id
  loop
    v_debtors := array_append(v_debtors, r.family_id);
    v_debts := array_append(v_debts, -r.net_balance_cents);
  end loop;

  v_creditor_count := coalesce(array_length(v_creditors, 1), 0);
  v_debtor_count := coalesce(array_length(v_debtors, 1), 0);

  while i <= v_creditor_count and j <= v_debtor_count loop
    v_amount := least(v_credits[i], v_debts[j]);

    if v_amount > 0 then
      payer_family_id := v_debtors[j];
      receiver_family_id := v_creditors[i];
      amount_cents := v_amount;
      return next;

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

revoke all on function public.season_family_settlement_suggestions(uuid) from public, anon;
grant execute on function public.season_family_settlement_suggestions(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Autorização dos comprovantes passa a aceitar qualquer família da temporada.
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
  v_receipt public.expense_receipts;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_existing from public.expenses where id = p_expense_id;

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

  if p_storage_path is null or not exists (
    select 1
    from public.season_families sf
    where sf.season_id = v_existing.season_id
      and sf.status = 'active'
      and left(trim(p_storage_path), 37) = sf.family_id::text || '/'
  ) then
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
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_receipt from public.expense_receipts where id = p_receipt_id;

  if v_receipt.id is null then
    raise exception 'RECEIPT_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select * into v_expense from public.expenses where id = v_receipt.expense_id;

  if v_expense.created_by <> auth.uid() and not public.is_season_organizer(v_expense.season_id) then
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

-- cancel_expense: criador ou organizador da temporada.
create or replace function public.cancel_expense(p_expense_id uuid)
returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.expenses;
  v_updated public.expenses;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select * into v_existing from public.expenses where id = p_expense_id for update;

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

  update public.expenses
  set status = 'cancelled', deleted_at = now()
  where id = p_expense_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.cancel_expense(uuid) from public, anon;
grant execute on function public.cancel_expense(uuid) to authenticated;
