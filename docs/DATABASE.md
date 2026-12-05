# Banco de dados

PostgreSQL gerenciado pelo Supabase. Migrations versionadas em `supabase/migrations`.

## Convenções

- **UUID** em todas as chaves primárias (`public.gen_uuid()` → `gen_random_uuid()`).
- **Dinheiro em centavos**: `BIGINT`, nunca `NUMERIC`/`FLOAT`.
- **`timestamptz`** para instantes; `date` para o dia da compra.
- **Nada de `ON DELETE CASCADE` em histórico financeiro** — usa-se `RESTRICT` e remoção lógica.
  A exceção é a exclusão administrativa explícita de temporada/subgasto (migration 0023), que
  apaga as linhas dependentes em uma RPC transacional e auditada.
- Toda tabela com `updated_at` tem trigger `set_updated_at()`.

## Migrations

| Arquivo | Conteúdo |
| --- | --- |
| `20260101000001_extensions_and_types.sql` | Enums, `set_updated_at`, `gen_uuid`, `sha256_hex`, `random_token`, `safe_uuid` |
| `20260101000002_profiles_families_invitations.sql` | `profiles`, `families`, `family_members`, `invitations`, helpers de autorização |
| `20260101000003_seasons_groups.sql` | `seasons`, `season_members`, `categories`, `expense_groups`, `expense_group_members` |
| `20260101000004_expenses.sql` | `expenses`, `expense_members`, `expense_receipts`, validações e invariante da divisão |
| `20260101000005_settlements_audit.sql` | `settlements`, sugestões, `audit_logs`, triggers de auditoria |
| `20260101000006_auth_functions.sql` | `handle_new_user`, `create_family`, `create_invitation`, `invitation_preview`, `accept_invitation` |
| `20260101000007_finance_functions.sql` | `season_balances`, `settlement_suggestions` |
| `20260101000008_storage_receipts.sql` | Bucket privado `receipts` + políticas |
| `20260101000009_seed_categories.sql` | 10 categorias padrão globais |
| `20260101000010_grants.sql` | `GRANT` explícito por tabela/função; `anon` só acessa `invitation_preview` |
| `20260101000011_stage2_integrity.sql` | Triggers de guarda (dono, identidade de membro, último admin, convite, vínculos entre famílias) e exclusão auditada de grupo |
| `20260101000012_stage2_rpcs.sql` | RPCs transacionais de temporada (`create_season`, `update_season`, `set_season_members`) e grupo (`create_expense_group`, `update_expense_group`) |
| `20260101000013_phone_auth_and_member_link.sql` | Login por celular: e-mail sintético, vínculo de membro por telefone |
| `20260101000014_member_name_on_link.sql` | Nome do integrante gravado no perfil ao vincular por celular |
| `20260101000015_stage3_expense_rpcs.sql` | RPCs transacionais de despesa, comprovantes e histórico (`create_expense`, `update_expense`, `cancel_expense`, `attach_expense_receipt`, `delete_expense_receipt`, `expense_history`) |
| `20260101000016_stage4_visibility.sql` | Visibilidade financeira: representante vê todos os saldos/acertos; membro vê apenas o próprio saldo e os acertos em que participa |
| `20260101000017_representative_role.sql` | Novo valor `representative` no enum `user_role` |
| `20260101000018_representative_member_management.sql` | Representante gerencia membros (sem alterar papéis), vê todos os saldos/acertos e cadastro por celular |
| `20260101000019_family_seasons.sql` | Temporadas compartilhadas por famílias: `season_families`, `expense_family_shares`, `expenses.payer_family_id`, acertos entre famílias e RPCs `*_family_*` |
| `20260101000020_managed_families.sql` | Organizador sem vínculo automático: `create_managed_family`, dono lê/administra sem ser membro, perfis de quem gerencia |
| `20260101000021_grants_family_tables.sql` | `GRANT` das tabelas de rateio por família |
| `20260101000022_expense_split_groups.sql` | Subgastos por temporada (`season_split_groups`, `season_split_group_families`), rateio parcial e RPCs de sincronização |
| `20260101000023_delete_season_and_split_group.sql` | Exclusão administrativa de subgasto (com lançamentos) e de temporada inteira, com limpeza best-effort dos comprovantes |

Aplicação e validação: veja [ENVIRONMENT.md](ENVIRONMENT.md). `npm run db:validate` aplica todas
as migrations em um PostgreSQL WASM (PGlite) e roda 123 verificações funcionais.

---

## Perfis da família

| Papel (`family_members.role`) | Pode criar | Vê finanças | Administra |
| --- | --- | --- | --- |
| `admin` (dono) | representantes e membros | todos os saldos/acertos | família, temporadas, categorias, grupos, convites |
| `representative` | membros | todos os saldos/acertos | membros (remover/reativar), sem mudar papéis |
| `member` | — | saldos e acertos por família | próprias despesas e acertos |

O dono (`families.owner_id`) administra a família independentemente de ter vínculo ativo em
`family_members`. Ele pode participar como `admin` (ex.: na própria família) ou apenas organizar a
família, cadastrando um representante e os membros participantes.

---

## Modelo

```
auth.users 1──1 profiles
profiles 1──N families (owner_id)
profiles 1──N family_members N──1 families
families 1──N invitations
families N──N seasons (season_families) 1──N expenses
families 1──N expense_groups 1──N expense_group_members N──1 family_members
families 1──N categories (family_id NULL = padrão global)
seasons 1──N expenses N──1 family_members (payer_id) + families (payer_family_id)
expenses 1──N expense_family_shares N──1 families
expenses 1──N expense_receipts
seasons 1──N settlements (payer_family_id / receiver_family_id → families)
seasons 1──N settlement_suggestions 1──N settlement_suggestion_items
families 1──N audit_logs
```

A temporada pertence à família organizadora (`seasons.family_id`), mas o rateio é feito entre as
famílias ativas em `season_families`. A cota de cada família é registrada em
`expense_family_shares`; o acerto no fechamento é entre famílias, pelo representante.

## Tabelas

### `profiles`
| Coluna | Tipo | Regras |
| --- | --- | --- |
| `id` | uuid PK | FK `auth.users(id)` `ON DELETE CASCADE` |
| `name` | text | 1–80 caracteres |
| `avatar_url` | text | ≤ 2048 |
| `created_at`, `updated_at` | timestamptz | default `now()` |

Criada pelo trigger `on_auth_user_created` (`handle_new_user`), usando `raw_user_meta_data.name` ou
o prefixo do e-mail.

### `families`
`id`, `name` (2–80), `owner_id` → `profiles` `RESTRICT`, timestamps.
Índice em `owner_id`.

### `family_members`
`id`, `family_id` → `families` `RESTRICT`, `user_id` → `profiles` `RESTRICT`, `role`
(`admin`/`member`), `status` (`active`/`invited`/`removed`), `joined_at`.
Único por `(family_id, user_id)`. Índices `(family_id, status)` e `(user_id, status)`.

### `invitations`
`id`, `family_id`, `email` (minúsculo), `token_hash` (SHA-256, único, 64 hex), `expires_at`,
`status` (`pending`/`accepted`/`expired`/`revoked`), `invited_by`, `created_at`.
`expires_at > created_at`. Índices `(family_id, status)` e `email`.

### `seasons`
`id`, `family_id` (família organizadora), `name` (2–80), `description` (≤1000), `start_date`,
`end_date`, `status` (`planned`/`active`/`closed`), timestamps. `end_date >= start_date`.
Índices `(family_id, start_date desc)` e `(family_id, status)`.

### `season_families`
`id`, `season_id` → `seasons` `CASCADE`, `family_id` → `families` `RESTRICT`, `status`
(`active`/`removed`), `joined_at`. Único por `(season_id, family_id)`. Remoção lógica preserva o
histórico. A família organizadora entra automaticamente por trigger.

### `season_members`
Modelo legado (rateio por pessoa). Continua no banco apenas para histórico das temporadas antigas.
O app novo usa `season_families`.

### `categories`
`id`, `family_id` (NULL = padrão global), `name`, `icon` (nome Lucide), `is_active`, `created_at`.
Únicos: `lower(name)` quando global; `(family_id, lower(name))` quando da família.

### `expense_groups` / `expense_group_members`
Grupo: `id`, `family_id`, `name` (único por família), `description`, `created_at`.
Integrantes: `id`, `group_id` (`CASCADE` — grupo não é histórico financeiro), `family_member_id`
(`RESTRICT`), único por par.

### `expenses`
| Coluna | Regra |
| --- | --- |
| `amount_cents` | `> 0` |
| `description` | 1–200 |
| `season_id`, `payer_id`, `payer_family_id`, `created_by` | `RESTRICT`; `payer_family_id` precisa ser a família do pagador e participar da temporada |
| `category_id` | opcional, global ou de família participante |
| `purchased_at` | `date`, default `current_date` |
| `status` | `active` / `cancelled` |
| `deleted_at` | reservado para arquivamento; não usado para apagar |

Índices: `(season_id, purchased_at desc)`, `(season_id, status)`, `payer_id`,
`payer_family_id`, `category_id`, `created_by`.

### `expense_family_shares`
`id`, `expense_id`, `family_id`, `share_cents > 0`, `created_at`. Único por
`(expense_id, family_id)`. A soma das cotas é sempre igual a `expenses.amount_cents`.

### `expense_members`
Modelo legado (partes por pessoa) para despesas antigas. O app novo usa
`expense_family_shares`.

### `expense_receipts`
`id`, `expense_id`, `storage_path` (único), `file_name`, `mime_type` (lista fechada),
`file_size` (1 B–10 MB), `created_at`. O binário fica no Storage.

### `settlements`
`id`, `season_id`, `payer_family_id`, `receiver_family_id`, `amount_cents > 0`, `status`
(`pending`/`confirmed`/`contested`/`cancelled`), `created_by`, `confirmed_by`, `confirmed_at`,
timestamps. As colunas legadas `payer_id`/`receiver_id` ficam nulas nos acertos novos.
- `payer_family_id <> receiver_family_id`
- `status = 'confirmed'` exige `confirmed_at` e `confirmed_by` preenchidos.
Índices `(season_id, status)`, `payer_family_id`, `receiver_family_id`.

### `settlement_suggestions` / `settlement_suggestion_items`
Sugestão: `season_id`, `version` (único por temporada), `status` (`open`/`superseded`),
`generated_at`.
Item: `suggestion_id` (`CASCADE`), `payer_id`, `receiver_id`, `amount_cents > 0`, partes distintas.

### `audit_logs`
`id`, `family_id` (`RESTRICT`), `user_id` (`SET NULL`), `action` (ex.: `expenses.update`),
`entity_type`, `entity_id`, `old_data`/`new_data` (jsonb), `created_at`.
Índices `(family_id, created_at desc)`, `(entity_type, entity_id)`, `user_id`.
Escrita **somente** por trigger `SECURITY DEFINER`; não há política de INSERT.

---

## Invariantes garantidas no banco

1. **Soma das cotas = valor da despesa**
   `constraint trigger expense_family_shares_total` (deferida para o COMMIT) e
   `expenses_family_amount_total` (quando `amount_cents` muda). Despesas legadas sem cotas por
   família continuam validadas pelo invariante por pessoa.
2. **Pagador pertence a uma família da temporada**
   `validate_expense_row` valida `payer_id` em `season_families` e a coerência de
   `payer_family_id`; `validate_expense_family_share_row` rejeita família fora da temporada.
3. **Categoria compatível com a temporada** (`validate_expense_row`).
4. **Soma dos saldos = zero**
   Garantida estruturalmente: cada despesa credita `amount_cents` à família pagadora e debita
   exatamente `amount_cents` entre as famílias. `season_family_balances` não filtra nada que quebre
   isso.
5. **Divisão sempre igualitária entre famílias**
   `insert_expense_family_shares` distribui a sobra de centavos em ordem estável de `family_id`.
6. **Acerto confirmado exige confirmação registrada** (constraint).
7. **Temporada encerrada bloqueia novas despesas** (RLS `is_season_open`).
8. **Sem exclusão física no fluxo normal de despesa/participante.** A única exceção é a
   exclusão administrativa explícita de temporada ou subgasto (RPCs da migration 0023), que apaga
   os lançamentos vinculados em uma transação controlada e registra a temporada excluída na
   auditoria.

### Guardas de integridade (migration 0011)

Além do RLS, triggers `BEFORE UPDATE/DELETE` impedem estados impossíveis:

- `families.owner_id` é imutável. Enquanto tiver vínculo ativo, o dono precisa ser `admin`; ele
  pode sair da família (`status = removed`) sem perder a administração via `owner_id`.
- `family_members.family_id`/`user_id` são imutáveis e o último administrador ativo (que não seja o
  dono) não pode ser rebaixado ou removido.
- Convite `accepted`/`revoked`/`expired` é final; só um `pending` pode ser revogado.
- Temporada e grupo não mudam de família; participante/integrante precisa ser membro ativo da mesma
  família.
- Temporada encerrada não aceita troca de participantes (`set_season_members`) nem de famílias
  (`set_season_families`).
- Temporada com despesa ativa trava a lista de famílias (`SEASON_FAMILIES_LOCKED`).
- Exclusão de grupo gera registro de auditoria (o histórico de despesas não aponta para grupos).

## Funções e RPCs

| Função | Retorno | Autorização |
| --- | --- | --- |
| `create_family(name)` | `families` | Usuário autenticado; cria a própria família e vínculo admin |
| `create_managed_family(name)` | `families` | Usuário autenticado; cria família gerenciada sem vínculo de membro |
| `create_invitation(family_id, email, dias)` | token (texto) | Admin da família |
| `invitation_preview(token)` | família, e-mail, status, validade, já é membro | `anon` + `authenticated` |
| `accept_invitation(token)` | `family_id` | Usuário logado com o e-mail do convite |
| `create_season(...)` | `seasons` | Legado: admin da família; rateio por pessoa |
| `update_season(...)` | `seasons` | Legado: admin da família |
| `set_season_members(season_id, ids)` | inteiro | Legado: admin da família |
| `create_season_with_families(name, descrição, início, fim, status, family_ids)` | `seasons` | Admin da família organizadora; cria temporada e famílias atomicamente |
| `update_season_with_families(season_id, ..., family_ids)` | `seasons` | Admin da família organizadora; metadados e famílias (travadas após despesa) |
| `set_season_families(season_id, family_ids)` | inteiro | Admin da família organizadora; ativa/remove famílias preservando histórico |
| `delete_season(season_id)` | `text[]` (storage paths) | Admin da família organizadora; apaga a temporada, despesas, comprovantes, cotas, acertos, sugestões e subgastos |
| `season_split_groups_overview(season_id)` | subgastos + famílias + `expense_count` | Participante da temporada |
| `sync_season_split_groups(season_id, groups)` | `text[]` (storage paths) | Admin da família organizadora; cria/renomeia subgastos e, ao remover, apaga os lançamentos vinculados |
| `season_families_overview(season_id)` | famílias + contagem + representante | Participante da temporada |
| `list_family_directory()` | famílias cadastradas + representante | Usuário autenticado (seletor da temporada) |
| `create_expense_group(...)` | `expense_groups` | Admin da família; valida integrantes da mesma família |
| `update_expense_group(...)` | `expense_groups` | Admin da família; substitui integrantes atomicamente |
| `create_family_expense(...)` | `expenses` | Membro de família participante; cota igual entre famílias |
| `update_family_expense(...)` | `expenses` | Criador ou organizador; recalcula cotas |
| `season_family_balances(season_id)` | tabela de saldos por família | Participante da temporada |
| `season_family_settlement_suggestions(season_id)` | pares família pagadora→recebedora | Participante da temporada |
| `season_balances(season_id)`, `settlement_suggestions(season_id)` | tabelas legadas por pessoa | Mantidas para histórico/testes |
| `is_family_member`, `is_family_admin`, `has_season_access`, `is_season_open`, `is_season_participant` | boolean | Helpers de RLS |
| `assert_season_member`, `validate_expense_*`, `check_expense_*` | trigger | Uso interno |

Todas as funções sensíveis usam `SECURITY DEFINER` com `search_path` fixo e validam
explicitamente o vínculo do usuário. `EXECUTE` é revogado de `PUBLIC`/`anon` quando não é público.

## Storage

Bucket `receipts`, privado, limite de 10 MB, MIME permitido: JPEG, PNG, WebP, HEIC/HEIF, PDF.
Caminho obrigatório: `{family_id}/{expense_id}/{uuid}.{ext}`, com `family_id` de qualquer família
participante da temporada (o banco valida em `attach_expense_receipt`).
Políticas: leitura/upload para membros ativos da família do primeiro segmento; remoção/alteração
apenas para administradores. O app deve gerar `createSignedUrl` com validade curta.

## Tipos no frontend

`src/lib/database.types.ts` espelha o schema manualmente. Ao alterar uma migration, atualize:

1. `database.types.ts`
2. este documento
3. testes em `src/lib/finance.test.ts`, se a regra financeira mudar
