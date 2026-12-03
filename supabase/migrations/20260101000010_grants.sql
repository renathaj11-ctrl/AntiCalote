-- =============================================================================
-- 0010 — Privilégios de tabela para os papéis do Supabase
-- =============================================================================
-- RLS filtra LINHAS, mas não substitui GRANT: sem privilégio de tabela o
-- PostgREST responde "permission denied for table ..." antes de avaliar RLS.
-- Em projetos Supabase os default privileges normalmente fazem esse grant;
-- declarar aqui garante o mesmo comportamento em qualquer ambiente.
--
-- anon NÃO recebe acesso a tabelas: só executa a RPC pública
-- `invitation_preview`, que é SECURITY DEFINER e valida o token.
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public
  to authenticated, service_role;

grant usage, select on all sequences in schema public
  to authenticated, service_role;

-- Funções de trigger e helpers internos não precisam ser chamáveis por anon.
revoke all on function public.set_updated_at() from public, anon;
revoke all on function public.gen_uuid() from public, anon;
revoke all on function public.sha256_hex(text) from public, anon;
revoke all on function public.random_token() from public, anon;
revoke all on function public.safe_uuid(text) from public, anon;
revoke all on function public.assert_season_member(uuid, uuid) from public, anon;
revoke all on function public.validate_expense_row() from public, anon;
revoke all on function public.validate_expense_member_row() from public, anon;
revoke all on function public.check_expense_share_total() from public, anon;
revoke all on function public.check_expense_share_total_from_expense() from public, anon;
revoke all on function public.validate_settlement_confirmation() from public, anon;
revoke all on function public.handle_new_user() from public, anon;
revoke all on function public.audit_row_change() from public, anon;

-- Helpers usados em políticas e funções chamadas pelo cliente.
grant execute on function public.set_updated_at() to authenticated, service_role;
grant execute on function public.gen_uuid() to authenticated, service_role;
grant execute on function public.sha256_hex(text) to authenticated, service_role;
grant execute on function public.random_token() to authenticated, service_role;
grant execute on function public.safe_uuid(text) to authenticated, service_role;
grant execute on function public.assert_season_member(uuid, uuid) to authenticated, service_role;

-- A RPC pública continua disponível para o fluxo de convite sem sessão.
grant execute on function public.invitation_preview(text) to anon, authenticated;

-- Garante que todas as RPCs de negócio sejam executáveis pelo cliente logado.
grant execute on function public.create_family(text) to authenticated;
grant execute on function public.create_invitation(uuid, text, integer) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.season_balances(uuid) to authenticated;
grant execute on function public.settlement_suggestions(uuid) to authenticated;
grant execute on function public.is_family_member(uuid) to authenticated;
grant execute on function public.current_family_member_id(uuid) to authenticated;
grant execute on function public.is_family_admin(uuid) to authenticated;
grant execute on function public.shares_family_with(uuid) to authenticated;
grant execute on function public.season_family_id(uuid) to authenticated;
grant execute on function public.has_season_access(uuid) to authenticated;
grant execute on function public.is_season_open(uuid) to authenticated;
grant execute on function public.is_season_participant(uuid) to authenticated;
grant execute on function public.active_season_member_ids(uuid) to authenticated;
