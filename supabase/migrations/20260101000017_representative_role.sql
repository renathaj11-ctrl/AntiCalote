-- =============================================================================
-- 0017 — Papel "representante" na família
-- =============================================================================
-- Perfis:
--   admin          — dono da família (somente o criador). Cria representantes e membros.
--   representative — representante da família. Cria membros; não cria representantes.
--   member         — integrante comum.
--
-- O valor novo do enum é adicionado nesta migration e usado apenas na 0018,
-- porque o PostgreSQL não permite usar um valor recém-criado na mesma transação.
-- =============================================================================

alter type public.user_role add value if not exists 'representative';
