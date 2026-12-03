-- =============================================================================
-- 0001 — Extensões, tipos e utilitários
-- =============================================================================
-- Projeto: AntiCalote
-- Banco: PostgreSQL (Supabase)
--
-- Convenções:
--   * Todo identificador é UUID (gen_random_uuid()).
--   * Todo valor monetário é BIGINT em centavos. Nunca NUMERIC/FLOAT para dinheiro.
--   * Timestamps em timestamptz, servidor em UTC; o app exibe em America/Sao_Paulo.
--   * Exclusões de histórico financeiro são proibidas: usa-se status/deleted_at.
-- =============================================================================

-- Nenhuma extensão externa é necessária:
--   * gen_random_uuid() é nativo desde o PostgreSQL 13;
--   * sha256() e encode() são funções de núcleo (bytea → hex).
-- Isso mantém as migrations portáveis entre Supabase e Postgres puro.

create or replace function public.gen_uuid()
returns uuid
language sql
volatile
set search_path = pg_catalog, pg_temp
as $$
  select gen_random_uuid();
$$;

-- Hash SHA-256 em hexadecimal (usado para armazenar apenas o hash do convite).
create or replace function public.sha256_hex(p_text text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select encode(sha256(convert_to(p_text, 'UTF8')), 'hex');
$$;

-- Token opaco de 64 caracteres hexadecimais (2 UUIDs v4 = 244 bits de entropia).
create or replace function public.random_token()
returns text
language sql
volatile
set search_path = pg_catalog, pg_temp
as $$
  select replace(gen_random_uuid()::text, '-', '')
      || replace(gen_random_uuid()::text, '-', '');
$$;

-- -----------------------------------------------------------------------------
-- Tipos enumerados
-- -----------------------------------------------------------------------------
do $$
begin
  create type public.user_role as enum ('admin', 'member');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.member_status as enum ('active', 'invited', 'removed');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.invitation_status as enum ('pending', 'accepted', 'expired', 'revoked');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.season_status as enum ('planned', 'active', 'closed');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.season_member_status as enum ('active', 'removed');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.expense_status as enum ('active', 'cancelled');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.settlement_status as enum ('pending', 'confirmed', 'contested', 'cancelled');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.suggestion_status as enum ('open', 'superseded');
exception when duplicate_object then null;
end $$;

-- -----------------------------------------------------------------------------
-- updated_at automático
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Conversão segura de texto para UUID (usada em políticas do Storage,
-- onde o caminho do arquivo é texto livre e não pode quebrar a query).
-- -----------------------------------------------------------------------------
create or replace function public.safe_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = pg_catalog, pg_temp
as $$
begin
  if p_text is null or p_text = '' then
    return null;
  end if;
  return p_text::uuid;
exception
  when others then
    return null;
end;
$$;

comment on function public.safe_uuid(text) is
  'Converte texto em uuid retornando NULL em vez de erro. Usada em políticas de Storage.';
