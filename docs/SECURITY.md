# Segurança

## Princípio central

O frontend é público: qualquer pessoa pode ler o bundle, copiar a `anon key` e chamar a API do
Supabase diretamente. **Toda autorização é feita no PostgreSQL**, por RLS e por validação explícita
dentro das funções `SECURITY DEFINER`. A interface esconder um botão não é controle de acesso.

## Autenticação

- Supabase Auth com e-mail e senha.
- Sessão persistida no cliente; renovação automática de token.
- Recuperação de senha por link com redirecionamento para `/reset-password`.
- Rotas privadas exigem sessão; rotas de login redirecionam usuário autenticado.
- Redirecionamento pós-login só aceita caminhos internos (`/...`), bloqueando open redirect.
- Cadastro **não** é oferecido publicamente. O acesso a dados depende de um convite aceito.

### Cadastro somente por convite

O fluxo recomendado para produção:

1. Administrador gera o convite (`create_invitation`).
2. O convidado abre `/invite/:token`; a função pública `invitation_preview` valida o token.
3. A conta é criada pela Edge Function `invite-signup` (service role, no servidor), que valida o
   token antes de criar o usuário.
4. O cliente entra com a senha e chama `accept_invitation`, que confere o e-mail do JWT.

Sem a Edge Function configurada, o app usa `auth.signUp` do Supabase (modo de desenvolvimento).
Nesse modo, mantenha o cadastro habilitado no painel, ciente de que contas órfãs podem ser criadas
— elas **não** acessam nenhuma família, porque o vínculo exige convite. Para produção, desabilite o
cadastro público e configure `VITE_INVITE_SIGNUP_FUNCTION` (veja ENVIRONMENT.md).

### Cadastro pelo administrador ou representante

O admin (dono) e o representante também criam contas diretamente pela tela **Família**:

1. O app chama a Edge Function `create-family-member` com nome, celular, senha e perfil.
2. A função usa a `service_role` e confere no banco se quem chamou é admin ou representante ativo.
3. Só o admin pode pedir o perfil `representative`; o representante cria apenas `member`.
4. A conta usa o e-mail técnico `<celular>@celular.choranopix.app` (mesmo login por celular). Se o
   celular já tiver conta, ela é vinculada à família sem alterar a senha.

O cliente nunca recebe a `service_role`; a Edge Function é a única camada que cria usuários no Auth.

## RLS — matriz resumida

| Tabela | SELECT | INSERT | UPDATE | DELETE |
| --- | --- | --- | --- | --- |
| `profiles` | próprio + quem compartilha família + membros que administra | próprio id | próprio id | — |
| `families` | membro ativo ou dono | — (RPC) | admin/dono | — |
| `family_members` | membro da família ou admin/dono | — (RPC) | admin gerencia papéis; admin/representante remove e reativa | — (remoção lógica) |
| `invitations` | admin | admin (RPC) | admin | — |
| `seasons` | membro ativo | admin | admin | — |
| `season_members` | membro da família | admin | admin | — |
| `categories` | globais + da família ou admin/dono | admin | admin | — |
| `expense_groups` | membro ativo | admin | admin | — |
| `expense_group_members` | membro ativo | admin | — | admin |
| `expenses` | membro da família | participante da temporada, temporada aberta, `created_by = auth.uid()` | criador ou admin, temporada aberta | — |
| `expense_members` | membro da família | criador/admin da despesa, temporada aberta | idem | idem |
| `expense_receipts` | membro da família | criador/admin, temporada aberta | — | criador/admin |
| `settlements` | membro da família **pagador ou recebedor**, admin ou representante | participante, pagador = próprio membro ou admin | recebedor, criador ou admin | — |
| `settlement_suggestions` / `_items` | membro da família | — (RPC) | — | — |
| `audit_logs` | admin | — (trigger) | — | — |

Regras adicionais:

- Despesa em temporada `closed` é bloqueada na política de INSERT/UPDATE.
- Nenhuma tabela financeira concede DELETE ao cliente.
- `family_members` e `invitations` só são escritas por funções `SECURITY DEFINER`.
- A troca de participantes de temporada encerrada é bloqueada na RPC `set_season_members`.
- `season_balances()` e `settlement_suggestions()` aplicam visibilidade no servidor: o representante
  (dono/admin) recebe todos os participantes; os demais membros recebem apenas o próprio saldo e as
  transferências em que são pagadores.

### GRANTs (migration 0010)

RLS não basta: o PostgREST também exige `GRANT` de tabela para o papel `authenticated`. A migration
0010 concede apenas o necessário:

- `authenticated`: `SELECT/INSERT/UPDATE/DELETE` conforme a matriz acima (o RLS continua filtrando).
- `anon`: **nenhum** acesso a tabelas; só `EXECUTE` em `invitation_preview`.
- Funções internas: `EXECUTE` revogado de `PUBLIC`/`anon`; liberado para `authenticated` apenas nas
  RPCs de uso legítimo.

### Guardas de estado (migration 0011)

Triggers impedem operações que o RLS, sozinho, deixaria passar:

- dono da família imutável; último administrador ativo protegido;
- identidade de `family_members` (`family_id`, `user_id`) imutável;
- convite finalizado não volta a `pending`;
- temporada/grupo não trocam de família e só aceitam membros ativos da mesma família;
- exclusão de grupo é auditada.

## Funções `SECURITY DEFINER`

- Sempre com `set search_path = public, pg_temp` (ou `pg_catalog` quando não tocam tabelas).
- Sempre validam `auth.uid()` e o vínculo com a família/temporada.
- `EXECUTE` revogado de `PUBLIC`/`anon` quando a função não é pública.
- `invitation_preview` é a única função deliberadamente pública; recebe apenas o token secreto e
  devolve nome da família, e-mail convidado e status.
- Triggers de auditoria são `SECURITY DEFINER` para gravar em `audit_logs`, tabela sem política de
  INSERT.

## Segredos

| Variável | Onde pode existir |
| --- | --- |
| `VITE_SUPABASE_URL` | cliente, Vercel, repositório (`.env.example`) |
| `VITE_SUPABASE_ANON_KEY` | cliente, Vercel — pública por definição |
| `SUPABASE_SERVICE_ROLE_KEY` | **somente** Edge Function / servidor |
| `SUPABASE_DB_URL` / senha do banco | somente máquina do desenvolvedor / CI |
| `RESEND_API_KEY` | somente Edge Function `send-invitation` |
| `INVITATION_FROM_EMAIL`, `APP_URL` | somente Edge Function `send-invitation` |

- `.env`, `.env.local` e `supabase/.env` estão no `.gitignore`.
- Nunca use prefixo `VITE_` em segredo: tudo com esse prefixo vai para o bundle.
- Se a `service_role` vazar, rotacione imediatamente no painel do Supabase.

## Storage

- Bucket `receipts` **privado** (sem acesso anônimo).
- Caminho obrigatório `{family_id}/{expense_id}/{arquivo}`.
- Leitura e upload: membro ativo da família do primeiro segmento do caminho.
- Remoção/alteração: apenas administradores (evita destruir prova).
- Exibição no app por `createSignedUrl` com validade curta; nunca URL pública.
- Limite de 10 MB e lista fechada de MIME.

## Auditoria

- Triggers em famílias, membros, convites, temporadas, participantes, categorias, grupos, despesas,
  divisões, comprovantes e acertos.
- Guarda estado anterior e posterior (`jsonb`), usuário e data.
- Sem política de INSERT/UPDATE/DELETE: nem o administrador altera a trilha.
- Leitura restrita a administradores da família.

## Ameaças consideradas

| Ameaça | Mitigação |
| --- | --- |
| Usuário de outra família lê despesas | RLS por vínculo ativo + testes de isolamento |
| Membro se promove a admin | `family_members` sem UPDATE para membros; RPC valida admin; trigger protege último admin |
| Membro cria/edita temporada ou grupo | RPCs exigem `is_family_admin`; trigger valida vínculo entre famílias |
| Dono da família é rebaixado | trigger de imutabilidade em `families.owner_id` e `family_members` |
| Reabrir convite revogado | trigger impede transição de status final |
| Trocar participantes de temporada encerrada | RPC bloqueia `status = closed` |
| Forjar `amount_cents` ou partes | constraint trigger no COMMIT; RLS valida temporada |
| Apagar histórico para esconder erro | DELETE negado no fluxo normal; cancelamento lógico + auditoria. Exclusão de temporada/subgasto é exclusiva do admin organizador, exige confirmação e é auditada |
| Reutilizar convite | token único, status `accepted`, verificação de e-mail |
| Adivinhar token de convite | 244 bits de entropia, só hash no banco, expiração |
| Ler comprovante por URL vazada | bucket privado + URL assinada de curta duração |
| Injetar SQL | queries parametrizadas (PostgREST) e funções com `search_path` fixo |
| Open redirect no login | apenas caminhos internos são aceitos |
| Vazamento de `service_role` | proibida no frontend; usada só em Edge Function |

## Checklist antes de produção

- [ ] Cadastro público desabilitado no Supabase Auth.
- [ ] Edge Function `invite-signup` publicada e `VITE_INVITE_SIGNUP_FUNCTION` configurada.
- [ ] Edge Function `send-invitation` publicada, com `RESEND_API_KEY`, `INVITATION_FROM_EMAIL` e
      `APP_URL` configurados, e `VITE_INVITE_EMAIL_FUNCTION` no frontend (opcional).
- [ ] `Site URL` e `Redirect URLs` restritos ao domínio real.
- [ ] Confirmação de e-mail habilitada.
- [ ] Migrations aplicadas e `npm run db:validate` verde.
- [ ] Bucket `receipts` privado (verificar no painel).
- [ ] `npm run build` sem erros.
- [ ] Nenhum `.env` commitado (`git log --all -- .env*`).
- [ ] Headers de segurança ativos na Vercel (`vercel.json`).
