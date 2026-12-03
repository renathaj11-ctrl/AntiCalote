-- =============================================================================
-- 0003 — Temporadas, participantes, categorias e grupos de divisão
-- =============================================================================

-- -----------------------------------------------------------------------------
-- seasons
-- -----------------------------------------------------------------------------
create table if not exists public.seasons (
  id uuid primary key default public.gen_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 1000),
  start_date date not null,
  end_date date,
  status public.season_status not null default 'planned',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint seasons_dates_valid check (end_date is null or end_date >= start_date)
);

create index if not exists seasons_family_start_idx
  on public.seasons (family_id, start_date desc);
create index if not exists seasons_family_status_idx
  on public.seasons (family_id, status);

create trigger seasons_set_updated_at
before update on public.seasons
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- season_members — participantes da temporada
-- -----------------------------------------------------------------------------
create table if not exists public.season_members (
  id uuid primary key default public.gen_uuid(),
  season_id uuid not null references public.seasons (id) on delete restrict,
  family_member_id uuid not null references public.family_members (id) on delete restrict,
  status public.season_member_status not null default 'active',
  joined_at timestamptz not null default now(),
  constraint season_members_unique unique (season_id, family_member_id)
);

create index if not exists season_members_season_status_idx
  on public.season_members (season_id, status);
create index if not exists season_members_member_idx
  on public.season_members (family_member_id);

comment on table public.season_members is
  'Participação por temporada. Remover participante é lógico e não apaga despesas.';

-- -----------------------------------------------------------------------------
-- categories — padrão (family_id NULL) ou personalizadas por família
-- -----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default public.gen_uuid(),
  family_id uuid references public.families (id) on delete restrict,
  name text not null check (char_length(trim(name)) between 1 and 60),
  icon text not null default 'circle-ellipsis' check (char_length(icon) between 1 and 60),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists categories_default_name_unique
  on public.categories (lower(name))
  where family_id is null;

create unique index if not exists categories_family_name_unique
  on public.categories (family_id, lower(name))
  where family_id is not null;

create index if not exists categories_family_active_idx
  on public.categories (family_id, is_active);

-- -----------------------------------------------------------------------------
-- expense_groups — grupos reutilizáveis de divisão
-- -----------------------------------------------------------------------------
create table if not exists public.expense_groups (
  id uuid primary key default public.gen_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  name text not null check (char_length(trim(name)) between 1 and 60),
  description text check (description is null or char_length(description) <= 500),
  created_at timestamptz not null default now(),
  constraint expense_groups_unique_name unique (family_id, name)
);

create index if not exists expense_groups_family_idx
  on public.expense_groups (family_id);

create table if not exists public.expense_group_members (
  id uuid primary key default public.gen_uuid(),
  group_id uuid not null references public.expense_groups (id) on delete cascade,
  family_member_id uuid not null references public.family_members (id) on delete restrict,
  constraint expense_group_members_unique unique (group_id, family_member_id)
);

create index if not exists expense_group_members_group_idx
  on public.expense_group_members (group_id);
create index if not exists expense_group_members_member_idx
  on public.expense_group_members (family_member_id);

-- -----------------------------------------------------------------------------
-- Helpers de temporada
-- -----------------------------------------------------------------------------
create or replace function public.season_family_id(p_season_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.family_id from public.seasons s where s.id = p_season_id;
$$;

create or replace function public.has_season_access(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_family_member(public.season_family_id(p_season_id));
$$;

create or replace function public.is_season_open(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.seasons s
    where s.id = p_season_id and s.status <> 'closed'
  );
$$;

create or replace function public.is_season_participant(p_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.season_members sm
    join public.family_members fm on fm.id = sm.family_member_id
    where sm.season_id = p_season_id
      and sm.status = 'active'
      and fm.user_id = auth.uid()
      and fm.status = 'active'
  );
$$;

create or replace function public.active_season_member_ids(p_season_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select sm.family_member_id
  from public.season_members sm
  where sm.season_id = p_season_id
    and sm.status = 'active';
$$;

revoke all on function public.season_family_id(uuid) from public, anon;
revoke all on function public.has_season_access(uuid) from public, anon;
revoke all on function public.is_season_open(uuid) from public, anon;
revoke all on function public.is_season_participant(uuid) from public, anon;
revoke all on function public.active_season_member_ids(uuid) from public, anon;

grant execute on function public.season_family_id(uuid) to authenticated;
grant execute on function public.has_season_access(uuid) to authenticated;
grant execute on function public.is_season_open(uuid) to authenticated;
grant execute on function public.is_season_participant(uuid) to authenticated;
grant execute on function public.active_season_member_ids(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.seasons enable row level security;
alter table public.season_members enable row level security;
alter table public.categories enable row level security;
alter table public.expense_groups enable row level security;
alter table public.expense_group_members enable row level security;

drop policy if exists seasons_select_member on public.seasons;
create policy seasons_select_member on public.seasons
  for select to authenticated
  using (public.is_family_member(family_id));

drop policy if exists seasons_insert_admin on public.seasons;
create policy seasons_insert_admin on public.seasons
  for insert to authenticated
  with check (public.is_family_admin(family_id));

drop policy if exists seasons_update_admin on public.seasons;
create policy seasons_update_admin on public.seasons
  for update to authenticated
  using (public.is_family_admin(family_id))
  with check (public.is_family_admin(family_id));

drop policy if exists season_members_select_member on public.season_members;
create policy season_members_select_member on public.season_members
  for select to authenticated
  using (public.has_season_access(season_id));

drop policy if exists season_members_insert_admin on public.season_members;
create policy season_members_insert_admin on public.season_members
  for insert to authenticated
  with check (public.is_family_admin(public.season_family_id(season_id)));

drop policy if exists season_members_update_admin on public.season_members;
create policy season_members_update_admin on public.season_members
  for update to authenticated
  using (public.is_family_admin(public.season_family_id(season_id)))
  with check (public.is_family_admin(public.season_family_id(season_id)));

drop policy if exists categories_select_visible on public.categories;
create policy categories_select_visible on public.categories
  for select to authenticated
  using (family_id is null or public.is_family_member(family_id));

drop policy if exists categories_insert_admin on public.categories;
create policy categories_insert_admin on public.categories
  for insert to authenticated
  with check (family_id is not null and public.is_family_admin(family_id));

drop policy if exists categories_update_admin on public.categories;
create policy categories_update_admin on public.categories
  for update to authenticated
  using (family_id is not null and public.is_family_admin(family_id))
  with check (family_id is not null and public.is_family_admin(family_id));

drop policy if exists expense_groups_select_member on public.expense_groups;
create policy expense_groups_select_member on public.expense_groups
  for select to authenticated
  using (public.is_family_member(family_id));

drop policy if exists expense_groups_write_admin on public.expense_groups;
create policy expense_groups_write_admin on public.expense_groups
  for insert to authenticated
  with check (public.is_family_admin(family_id));

drop policy if exists expense_groups_update_admin on public.expense_groups;
create policy expense_groups_update_admin on public.expense_groups
  for update to authenticated
  using (public.is_family_admin(family_id))
  with check (public.is_family_admin(family_id));

drop policy if exists expense_group_members_select_member on public.expense_group_members;
create policy expense_group_members_select_member on public.expense_group_members
  for select to authenticated
  using (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and public.is_family_member(g.family_id)
    )
  );

drop policy if exists expense_group_members_insert_admin on public.expense_group_members;
create policy expense_group_members_insert_admin on public.expense_group_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and public.is_family_admin(g.family_id)
    )
  );

drop policy if exists expense_group_members_delete_admin on public.expense_group_members;
create policy expense_group_members_delete_admin on public.expense_group_members
  for delete to authenticated
  using (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and public.is_family_admin(g.family_id)
    )
  );
