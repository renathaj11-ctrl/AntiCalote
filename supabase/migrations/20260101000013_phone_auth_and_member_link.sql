-- =============================================================================
-- 0013 — Autenticação por celular (sem SMS) e vínculo direto de membro
-- =============================================================================
-- Mantém o schema anterior intacto, atualiza o fallback de nome no cadastro e
-- adiciona RPC para o administrador vincular à família um usuário já criado no
-- Supabase Auth pelo número de celular.
-- =============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_email_local text;
begin
  v_email_local := nullif(split_part(coalesce(new.email, ''), '@', 1), '');

  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    v_email_local,
    nullif(trim(coalesce(new.phone, '')), ''),
    'Membro'
  );

  insert into public.profiles (id, name)
  values (new.id, left(v_name, 80))
  on conflict (id) do nothing;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- add_family_member_by_phone: vincula à família um usuário já criado no Supabase
-- Auth (com e-mail técnico `<digits>@celular.choranopix.app` ou `phone`).
-- -----------------------------------------------------------------------------
create or replace function public.add_family_member_by_phone(
  p_family_id uuid,
  p_phone text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_trimmed text;
  v_digits text;
  v_user_id uuid;
  v_existing public.family_members;
  v_member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'insufficient_privilege';
  end if;

  if not public.is_family_admin(p_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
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

revoke all on function public.add_family_member_by_phone(uuid, text) from public, anon;
grant execute on function public.add_family_member_by_phone(uuid, text) to authenticated;
