-- =============================================================================
-- 0002 — Perfis, famílias, membros e convites
-- =============================================================================

-- -----------------------------------------------------------------------------
-- profiles — espelho público (nome/avatar) de auth.users
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 2048),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

comment on table public.profiles is
  'Dados públicos mínimos do usuário. Criado automaticamente por handle_new_user().';

-- -----------------------------------------------------------------------------
-- families
-- -----------------------------------------------------------------------------
create table if not exists public.families (
  id uuid primary key default public.gen_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists families_owner_idx on public.families (owner_id);

create trigger families_set_updated_at
before update on public.families
for each row execute function public.set_updated_at();

comment on table public.families is
  'Raiz do tenant. Um usuário pode ser membro de várias famílias (family_members é N:N).';

-- -----------------------------------------------------------------------------
-- family_members
-- -----------------------------------------------------------------------------
create table if not exists public.family_members (
  id uuid primary key default public.gen_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  role public.user_role not null default 'member',
  status public.member_status not null default 'active',
  joined_at timestamptz not null default now(),
  constraint family_members_unique_user unique (family_id, user_id)
);

create index if not exists family_members_family_status_idx
  on public.family_members (family_id, status);
create index if not exists family_members_user_status_idx
  on public.family_members (user_id, status);

comment on table public.family_members is
  'Vínculo usuário↔família. Remoção é lógica (status = removed) para preservar histórico.';

-- -----------------------------------------------------------------------------
-- invitations
-- -----------------------------------------------------------------------------
create table if not exists public.invitations (
  id uuid primary key default public.gen_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  token_hash text not null unique check (char_length(token_hash) = 64),
  expires_at timestamptz not null,
  status public.invitation_status not null default 'pending',
  invited_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint invitations_expiry_after_creation check (expires_at > created_at)
);

create index if not exists invitations_family_status_idx
  on public.invitations (family_id, status);
create index if not exists invitations_email_idx
  on public.invitations (email);

comment on table public.invitations is
  'Convite de uso único. O token em claro só existe no link entregue ao convidado; '
  'o banco guarda apenas o hash SHA-256.';

-- -----------------------------------------------------------------------------
-- Helpers de autorização (SECURITY DEFINER para não recursar em RLS)
-- -----------------------------------------------------------------------------
create or replace function public.is_family_member(p_family_id uuid)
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
  );
$$;

create or replace function public.current_family_member_id(p_family_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select fm.id
  from public.family_members fm
  where fm.family_id = p_family_id
    and fm.user_id = auth.uid()
    and fm.status = 'active'
  limit 1;
$$;

create or replace function public.is_family_admin(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.families f
    where f.id = p_family_id
      and f.owner_id = auth.uid()
  )
  or exists (
    select 1
    from public.family_members fm
    where fm.family_id = p_family_id
      and fm.user_id = auth.uid()
      and fm.status = 'active'
      and fm.role = 'admin'
  );
$$;

create or replace function public.shares_family_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user_id = auth.uid()
  or exists (
    select 1
    from public.family_members me
    join public.family_members other on other.family_id = me.family_id
    where me.user_id = auth.uid()
      and me.status = 'active'
      and other.user_id = p_user_id
      and other.status = 'active'
  );
$$;

revoke all on function public.is_family_member(uuid) from public, anon;
revoke all on function public.current_family_member_id(uuid) from public, anon;
revoke all on function public.is_family_admin(uuid) from public, anon;
revoke all on function public.shares_family_with(uuid) from public, anon;

grant execute on function public.is_family_member(uuid) to authenticated;
grant execute on function public.current_family_member_id(uuid) to authenticated;
grant execute on function public.is_family_admin(uuid) to authenticated;
grant execute on function public.shares_family_with(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.invitations enable row level security;

-- profiles: o próprio usuário e pessoas com quem compartilha família.
drop policy if exists profiles_select_shared on public.profiles;
create policy profiles_select_shared on public.profiles
  for select to authenticated
  using (public.shares_family_with(id));

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- families: leitura para membros ativos, escrita administrativa.
drop policy if exists families_select_member on public.families;
create policy families_select_member on public.families
  for select to authenticated
  using (public.is_family_member(id));

drop policy if exists families_update_admin on public.families;
create policy families_update_admin on public.families
  for update to authenticated
  using (public.is_family_admin(id))
  with check (public.is_family_admin(id));

-- family_members: leitura para membros da mesma família; escrita só via RPC/admin.
drop policy if exists family_members_select_member on public.family_members;
create policy family_members_select_member on public.family_members
  for select to authenticated
  using (public.is_family_member(family_id));

drop policy if exists family_members_update_admin on public.family_members;
create policy family_members_update_admin on public.family_members
  for update to authenticated
  using (public.is_family_admin(family_id))
  with check (public.is_family_admin(family_id));

-- invitations: apenas administradores da família leem/gerenciam.
drop policy if exists invitations_select_admin on public.invitations;
create policy invitations_select_admin on public.invitations
  for select to authenticated
  using (public.is_family_admin(family_id));

drop policy if exists invitations_insert_admin on public.invitations;
create policy invitations_insert_admin on public.invitations
  for insert to authenticated
  with check (public.is_family_admin(family_id) and invited_by = auth.uid());

drop policy if exists invitations_update_admin on public.invitations;
create policy invitations_update_admin on public.invitations
  for update to authenticated
  using (public.is_family_admin(family_id))
  with check (public.is_family_admin(family_id));
