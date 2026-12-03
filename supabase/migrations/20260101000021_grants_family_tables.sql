-- =============================================================================
-- 0021 — Privilégios de tabela para as tabelas criadas na 0019
-- =============================================================================
-- `season_families` e `expense_family_shares` nasceram depois da 0010, que só
-- concede privilégios às tabelas existentes naquele momento. Em ambientes cujo
-- papel de migração não herda ALTER DEFAULT PRIVILEGES (ex.: SQL Editor rodando
-- como outro papel), o PostgREST responde "permission denied for table ..."
-- (42501) antes mesmo de avaliar a RLS.
--
-- Este grant replica o comportamento da 0010. A RLS continua sendo a camada de
-- autorização: os privilégios aqui apenas permitem que o PostgREST chegue até
-- as políticas.
-- =============================================================================

grant select, insert, update, delete on table public.season_families
  to authenticated, service_role;

grant select, insert, update, delete on table public.expense_family_shares
  to authenticated, service_role;
