-- =============================================================================
-- 0011 — Integridade administrativa (Etapa 2)
-- =============================================================================
-- RLS decide QUEM pode escrever. Estes triggers garantem O QUE pode ser escrito:
--   * vínculos não podem trocar de família/usuário (evita sequestro de vínculo);
--   * participante da temporada e integrante de grupo precisam ser membros
--     ativos da MESMA família;
--   * o dono da família nunca pode ser removido nem rebaixado;
--   * o último administrador ativo não pode ser removido;
--   * convite finalizado (aceito/revogado/expirado) é imutável;
--   * temporada encerrada não muda de participantes;
--   * grupos podem ser excluídos por administradores (não são histórico).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- families: o dono só muda por transferência explícita (não implementada).
-- -----------------------------------------------------------------------------
create or replace function public.guard_family_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.owner_id <> old.owner_id then
    raise exception 'FAMILY_OWNER_IMMUTABLE' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_family_update() from public, anon, authenticated;

drop trigger if exists families_guard_update on public.families;
create trigger families_guard_update
before update on public.families
for each row execute function public.guard_family_update();

-- -----------------------------------------------------------------------------
-- family_members: identidade imutável e dono sempre administrador ativo.
-- -----------------------------------------------------------------------------
create or replace function public.guard_family_member_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_id uuid;
begin
  if new.family_id <> old.family_id or new.user_id <> old.user_id then
    raise exception 'FAMILY_MEMBER_IDENTITY_IMMUTABLE' using errcode = 'check_violation';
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

-- -----------------------------------------------------------------------------
-- invitations: conteúdo imutável; status final não volta atrás.
-- -----------------------------------------------------------------------------
create or replace function public.guard_invitation_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.family_id <> old.family_id
     or new.email <> old.email
     or new.token_hash <> old.token_hash
     or new.invited_by <> old.invited_by then
    raise exception 'INVITATION_IMMUTABLE' using errcode = 'check_violation';
  end if;

  if old.status <> 'pending' and new.status <> old.status then
    raise exception 'INVITATION_ALREADY_FINAL' using errcode = 'check_violation';
  end if;

  if old.status <> 'pending' and new.expires_at <> old.expires_at then
    raise exception 'INVITATION_ALREADY_FINAL' using errcode = 'check_violation';
  end if;

  if new.status = 'pending' and old.status <> 'pending' then
    raise exception 'INVITATION_CANNOT_REOPEN' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_invitation_update() from public, anon, authenticated;

drop trigger if exists invitations_guard_update on public.invitations;
create trigger invitations_guard_update
before update on public.invitations
for each row execute function public.guard_invitation_update();

-- -----------------------------------------------------------------------------
-- seasons: temporada não muda de família.
-- -----------------------------------------------------------------------------
create or replace function public.guard_season_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.family_id <> old.family_id then
    raise exception 'SEASON_FAMILY_IMMUTABLE' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_season_update() from public, anon, authenticated;

drop trigger if exists seasons_guard_update on public.seasons;
create trigger seasons_guard_update
before update on public.seasons
for each row execute function public.guard_season_update();

-- -----------------------------------------------------------------------------
-- season_members: mesmo tenant, membro ativo, identidade imutável.
-- Temporada encerrada não ganha nem perde participantes (reabra antes).
-- -----------------------------------------------------------------------------
create or replace function public.validate_season_member_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_season_family_id uuid;
  v_season_status public.season_status;
  v_member_family_id uuid;
  v_member_status public.member_status;
begin
  select s.family_id, s.status
    into v_season_family_id, v_season_status
  from public.seasons s
  where s.id = new.season_id;

  if v_season_family_id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select fm.family_id, fm.status
    into v_member_family_id, v_member_status
  from public.family_members fm
  where fm.id = new.family_member_id;

  if v_member_family_id is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if v_member_family_id <> v_season_family_id then
    raise exception 'MEMBER_FROM_OTHER_FAMILY' using errcode = 'check_violation';
  end if;

  if v_member_status <> 'active' then
    raise exception 'MEMBER_NOT_ACTIVE' using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' then
    if new.season_id <> old.season_id or new.family_member_id <> old.family_member_id then
      raise exception 'SEASON_MEMBER_IDENTITY_IMMUTABLE' using errcode = 'check_violation';
    end if;

    if v_season_status = 'closed' and new.status <> old.status then
      raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
    end if;
  elsif v_season_status = 'closed' then
    raise exception 'SEASON_CLOSED' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_season_member_row() from public, anon, authenticated;

drop trigger if exists season_members_validate on public.season_members;
create trigger season_members_validate
before insert or update on public.season_members
for each row execute function public.validate_season_member_row();

-- -----------------------------------------------------------------------------
-- expense_groups / expense_group_members
-- -----------------------------------------------------------------------------
create or replace function public.guard_group_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.family_id <> old.family_id then
    raise exception 'GROUP_FAMILY_IMMUTABLE' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_group_update() from public, anon, authenticated;

drop trigger if exists expense_groups_guard_update on public.expense_groups;
create trigger expense_groups_guard_update
before update on public.expense_groups
for each row execute function public.guard_group_update();

create or replace function public.validate_group_member_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_group_family_id uuid;
  v_member_family_id uuid;
  v_member_status public.member_status;
begin
  select g.family_id into v_group_family_id
  from public.expense_groups g
  where g.id = new.group_id;

  if v_group_family_id is null then
    raise exception 'GROUP_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select fm.family_id, fm.status
    into v_member_family_id, v_member_status
  from public.family_members fm
  where fm.id = new.family_member_id;

  if v_member_family_id is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if v_member_family_id <> v_group_family_id then
    raise exception 'MEMBER_FROM_OTHER_FAMILY' using errcode = 'check_violation';
  end if;

  if v_member_status <> 'active' then
    raise exception 'MEMBER_NOT_ACTIVE' using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE'
     and (new.group_id <> old.group_id or new.family_member_id <> old.family_member_id) then
    raise exception 'GROUP_MEMBER_IDENTITY_IMMUTABLE' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_group_member_row() from public, anon, authenticated;

drop trigger if exists expense_group_members_validate on public.expense_group_members;
create trigger expense_group_members_validate
before insert or update on public.expense_group_members
for each row execute function public.validate_group_member_row();

-- Grupos não são histórico financeiro: exclusão permitida ao administrador.
drop policy if exists expense_groups_delete_admin on public.expense_groups;
create policy expense_groups_delete_admin on public.expense_groups
  for delete to authenticated
  using (public.is_family_admin(family_id));

-- Auditoria também na exclusão de grupo.
drop trigger if exists audit_expense_groups on public.expense_groups;
create trigger audit_expense_groups
after insert or update or delete on public.expense_groups
for each row execute function public.audit_row_change();

-- -----------------------------------------------------------------------------
-- categories: categoria não troca de família.
-- -----------------------------------------------------------------------------
create or replace function public.guard_category_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.family_id is distinct from old.family_id then
    raise exception 'CATEGORY_FAMILY_IMMUTABLE' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_category_update() from public, anon, authenticated;

drop trigger if exists categories_guard_update on public.categories;
create trigger categories_guard_update
before update on public.categories
for each row execute function public.guard_category_update();
