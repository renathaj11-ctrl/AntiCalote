-- =============================================================================
-- 0006 — Autenticação, convites e criação de família (RPCs)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Cria o perfil quando um usuário é criado no Supabase Auth.
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(new.email, 'membro'), '@', 1)
  );

  insert into public.profiles (id, name)
  values (new.id, left(v_name, 80))
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- create_family: cria a família e vincula o criador como administrador.
-- -----------------------------------------------------------------------------
create or replace function public.create_family(p_name text)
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

  insert into public.family_members (family_id, user_id, role, status)
  values (v_row.id, auth.uid(), 'admin', 'active');

  return v_row;
end;
$$;

revoke all on function public.create_family(text) from public, anon;
grant execute on function public.create_family(text) to authenticated;

-- -----------------------------------------------------------------------------
-- create_invitation: gera token de uso único e devolve o token em claro UMA vez.
-- O envio por e-mail (Edge Function) usa este retorno; o banco guarda só o hash.
-- -----------------------------------------------------------------------------
create or replace function public.create_invitation(
  p_family_id uuid,
  p_email text,
  p_expires_days integer default 7
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_token text;
  v_days integer;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.is_family_admin(p_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  v_email := lower(trim(coalesce(p_email, '')));
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'INVALID_EMAIL' using errcode = 'check_violation';
  end if;

  v_days := greatest(1, least(coalesce(p_expires_days, 7), 30));

  if exists (
    select 1
    from public.family_members fm
    join auth.users u on u.id = fm.user_id
    where fm.family_id = p_family_id
      and fm.status = 'active'
      and lower(u.email) = v_email
  ) then
    raise exception 'ALREADY_MEMBER' using errcode = 'unique_violation';
  end if;

  -- Um convite pendente por e-mail/família: o novo invalida o anterior.
  update public.invitations
  set status = 'revoked'
  where family_id = p_family_id
    and email = v_email
    and status = 'pending';

  v_token := public.random_token();

  insert into public.invitations (family_id, email, token_hash, expires_at, status, invited_by)
  values (
    p_family_id,
    v_email,
    public.sha256_hex(v_token),
    now() + make_interval(days => v_days),
    'pending',
    auth.uid()
  );

  return v_token;
end;
$$;

revoke all on function public.create_invitation(uuid, text, integer) from public, anon;
grant execute on function public.create_invitation(uuid, text, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- invitation_preview: usada na tela /invite/:token antes do cadastro.
-- Chamável sem sessão (o token é o segredo), mas NÃO revela dados da família
-- além do nome, e-mail convidado e validade.
-- -----------------------------------------------------------------------------
create or replace function public.invitation_preview(p_token text)
returns table (
  family_name text,
  email text,
  status public.invitation_status,
  expires_at timestamptz,
  already_member boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_token is null or char_length(p_token) < 16 then
    return;
  end if;

  return query
  select
    f.name,
    i.email,
    case
      when i.status = 'pending' and i.expires_at < now() then 'expired'::public.invitation_status
      else i.status
    end,
    i.expires_at,
    exists (
      select 1
      from public.family_members fm
      join auth.users u on u.id = fm.user_id
      where fm.family_id = i.family_id
        and fm.status = 'active'
        and lower(u.email) = i.email
    )
  from public.invitations i
  join public.families f on f.id = i.family_id
  where i.token_hash = public.sha256_hex(p_token)
  limit 1;
end;
$$;

revoke all on function public.invitation_preview(text) from public;
grant execute on function public.invitation_preview(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- accept_invitation: valida token + e-mail do usuário logado e cria o vínculo.
-- -----------------------------------------------------------------------------
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invitation public.invitations;
  v_email text;
  v_existing public.family_members;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = auth.uid();

  select * into v_invitation
  from public.invitations i
  where i.token_hash = public.sha256_hex(p_token)
  for update;

  if v_invitation.id is null then
    raise exception 'INVITE_INVALID' using errcode = 'no_data_found';
  end if;

  if v_invitation.status <> 'pending' then
    raise exception 'INVITE_ALREADY_USED' using errcode = 'check_violation';
  end if;

  if v_invitation.expires_at < now() then
    update public.invitations set status = 'expired' where id = v_invitation.id;
    raise exception 'INVITE_INVALID' using errcode = 'check_violation';
  end if;

  if v_email is null or v_email <> v_invitation.email then
    raise exception 'INVITE_EMAIL_MISMATCH' using errcode = 'insufficient_privilege';
  end if;

  select * into v_existing
  from public.family_members fm
  where fm.family_id = v_invitation.family_id
    and fm.user_id = auth.uid();

  if v_existing.id is null then
    insert into public.family_members (family_id, user_id, role, status)
    values (v_invitation.family_id, auth.uid(), 'member', 'active');
  elsif v_existing.status <> 'active' then
    update public.family_members
    set status = 'active', joined_at = now()
    where id = v_existing.id;
  end if;

  update public.invitations
  set status = 'accepted'
  where id = v_invitation.id;

  return v_invitation.family_id;
end;
$$;

revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
