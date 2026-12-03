-- =============================================================================
-- 0020 — Famílias gerenciadas (organizador sem vínculo automático)
-- =============================================================================
-- Regra de negócio:
--   * `families.owner_id` é o organizador/administrador da família;
--   * o organizador NÃO precisa ser membro da família para gerenciá-la;
--   * quem participa da temporada/rateio é apenas `family_members` ativo;
--   * `create_family` continua criando a família do próprio usuário (onboarding),
--     já que ali ele também é participante;
--   * `create_managed_family` cria uma família apenas para o organizador
--     cadastrar o representante e os membros.
--
-- Consequências nas políticas:
--   * o dono lê a família e os membros mesmo sem vínculo ativo;
--   * administradores/representantes leem os perfis de quem gerenciam;
--   * o dono pode sair da própria família (o acesso administrativo permanece
--     via `families.owner_id`).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- create_managed_family: cria a família sem inserir o chamador como membro.
-- -----------------------------------------------------------------------------
create or replace function public.create_managed_family(p_name text)
returns public.families
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.families;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if p_name is null or char_length(trim(p_name)) < 2 then
    raise exception 'FAMILY_NAME_REQUIRED' using errcode = 'check_violation';
  end if;

  insert into public.families (name, owner_id)
  values (trim(p_name), auth.uid())
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.create_managed_family(text) from public, anon;
grant execute on function public.create_managed_family(text) to authenticated;

comment on function public.create_managed_family(text) is
  'Cria uma família administrada pelo usuário logado, sem vinculá-lo como membro participante.';

-- -----------------------------------------------------------------------------
-- Guarda de family_members: o dono pode deixar de participar.
-- O papel de administrador continua garantido por families.owner_id.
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

  -- O dono pode sair da família (status removido); ele permanece administrador
  -- por owner_id. Enquanto tiver vínculo ativo, porém, precisa ser admin.
  if v_owner_id = new.user_id and new.status = 'active' and new.role <> 'admin' then
    raise exception 'OWNER_MUST_REMAIN_ADMIN' using errcode = 'check_violation';
  end if;

  -- A família não pode ficar sem administrador ativo além do próprio dono.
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

-- -----------------------------------------------------------------------------
-- shares_family_with: inclui quem administra a família do usuário consultado.
-- Necessário para o organizador ler o nome/avatar dos membros que gerencia.
-- -----------------------------------------------------------------------------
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
  )
  or exists (
    select 1
    from public.family_members target
    where target.user_id = p_user_id
      and target.status = 'active'
      and public.is_family_admin(target.family_id)
  );
$$;

revoke all on function public.shares_family_with(uuid) from public, anon;
grant execute on function public.shares_family_with(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS: o dono acessa a família/membros mesmo sem vínculo ativo.
-- -----------------------------------------------------------------------------
drop policy if exists families_select_member on public.families;
create policy families_select_member on public.families
  for select to authenticated
  using (public.is_family_member(id) or owner_id = auth.uid());

drop policy if exists family_members_select_member on public.family_members;
create policy family_members_select_member on public.family_members
  for select to authenticated
  using (public.is_family_member(family_id) or public.is_family_admin(family_id));

drop policy if exists categories_select_visible on public.categories;
create policy categories_select_visible on public.categories
  for select to authenticated
  using (
    family_id is null
    or public.is_family_member(family_id)
    or public.is_family_admin(family_id)
  );
