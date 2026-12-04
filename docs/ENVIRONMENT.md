# Ambiente e deploy

## Pré-requisitos

- Node.js 20+ (testado com Node 24)
- npm 10+
- Conta no [Supabase](https://supabase.com)
- (Opcional) Supabase CLI para aplicar migrations e publicar a Edge Function

## 1. Variáveis de ambiente

Copie `.env.example` para `.env.local`:

```bash
cp .env.example .env.local        # Linux/macOS
copy .env.example .env.local      # Windows (cmd/PowerShell)
```

| Variável | Obrigatória | Onde encontrar |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | sim | Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | sim | Project Settings → API → anon public |
| `VITE_APP_URL` | recomendada | URL pública do app (ex.: `http://localhost:5173`) |
| `VITE_INVITE_SIGNUP_FUNCTION` | produção | nome da Edge Function (`invite-signup`) |
| `VITE_INVITE_EMAIL_FUNCTION` | opcional | nome da Edge Function (`send-invitation`); sem ela o app mostra o link para copiar |
| `VITE_CREATE_MEMBER_FUNCTION` | opcional | nome da Edge Function de cadastro pelo app (padrão `create-family-member`) |

Sem URL/chave o app abre uma tela de configuração explicando o que falta — nunca uma tela branca.

> A `service_role` **nunca** entra em variável `VITE_*`. Ela é usada apenas dentro da Edge Function,
> onde o Supabase injeta `SUPABASE_SERVICE_ROLE_KEY` automaticamente.

## 2. Criar o projeto no Supabase

1. Crie um projeto em [supabase.com/dashboard](https://supabase.com/dashboard).
2. Anote a URL e a `anon key`.
3. Guarde a senha do banco (necessária apenas para o CLI).

## 3. Aplicar as migrations

### Opção A — Supabase CLI (recomendado)

```bash
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push
```

As migrations são aplicadas em ordem lexicográfica (`20260101000001` … `20260101000022`).

### Opção B — SQL Editor

Abra cada arquivo de `supabase/migrations` **na ordem numérica** e execute no SQL Editor do
Supabase. Não pule arquivos e não altere a ordem: há dependências entre tabelas, funções e triggers.

### Validar sem banco na nuvem

```bash
npm run db:validate
```

Esse comando sobe um PostgreSQL em WASM (PGlite), cria os stubs do Supabase (`auth.users`,
`auth.uid()`, `storage.*`, papéis `anon`/`authenticated`/`service_role`), aplica todas as migrations
e executa 114 verificações funcionais: divisão, saldos, acertos, convite, RLS, guardas de integridade,
RPCs de temporada/grupo, subgastos e auditoria.

### Smoke test contra o projeto real

Com `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` no ambiente:

```bash
npm run smoke
```

O script cria dois usuários e uma família temporários, exercita login, RLS, convite, temporada,
participantes, grupos e regras administrativas, e apaga tudo ao final. **Nunca** rode em produção.
A `service_role` é lida só em memória e não deve ser gravada em arquivo versionado.

## 4. Configurar o Auth

Em **Authentication**:

1. **Providers → Email:** habilitado.
2. **Confirm email:** habilitado (recomendado).
3. **Allow new users to sign up:**
   - **Produção:** desabilitado, após publicar a Edge Function `invite-signup`.
   - **Desenvolvimento sem a função:** habilitado; o app só cria conta pelo link de convite, mas o
     endpoint do Supabase fica aberto (contas criadas assim não acessam nenhuma família).
4. **URL Configuration:**
   - Site URL: `https://seu-dominio.com`
   - Redirect URLs: `http://localhost:5173/**`, `https://seu-dominio.com/**`,
     `https://*-seu-projeto.vercel.app/**` (preview)
5. **Password:** mínimo 8 caracteres.

## 5. Edge Function de convite (produção)

A função `supabase/functions/invite-signup/index.ts` cria a conta do convidado validando o token —
é o que permite desabilitar o cadastro público.

```bash
npx supabase functions deploy invite-signup
```

Depois:

1. Defina `VITE_INVITE_SIGNUP_FUNCTION=invite-signup` no `.env.local` e na Vercel.
2. Desabilite o cadastro público em Authentication → Providers → Email.
3. Rebuild/redeploy do frontend.

Sem essa variável, o app usa `auth.signUp` (modo de desenvolvimento).

### 5.1 Edge Function de envio de e-mail (opcional)

A função `supabase/functions/send-invitation/index.ts` envia o link do convite via Resend. Ela valida
o JWT do administrador e confere se o convite pertence à família dele; sem as variáveis abaixo,
responde `EMAIL_NOT_CONFIGURED` e o app continua exibindo o link para cópia manual.

```bash
npx supabase secrets set RESEND_API_KEY=re_... INVITATION_FROM_EMAIL="AntiCalote <convites@seudominio.com>" APP_URL=https://seu-dominio.com

npx supabase functions deploy send-invitation
```

Depois, defina `VITE_INVITE_EMAIL_FUNCTION=send-invitation` no `.env.local` e na Vercel.
O remetente precisa estar verificado no provedor. Nenhuma dessas variáveis vai para o frontend.

### 5.2 Edge Function de cadastro de integrantes (obrigatória)

A tela **Família → Criar usuário** usa a função `supabase/functions/create-family-member/index.ts`
para criar a conta no Auth com `service_role`. Ela valida no servidor se o chamador é **dono, admin ou
representante** da família de destino — inclusive nas **famílias gerenciadas**, em que o dono não tem
vínculo ativo em `family_members`.

```bash
npx supabase functions deploy create-family-member
```

Sempre que alterar esse arquivo, rode o deploy de novo: o deploy da Vercel publica apenas o
frontend, não as Edge Functions. Uma versão antiga da função (que só aceita vínculo ativo) retorna
`FORBIDDEN` ao cadastrar em famílias gerenciadas.

## 6. Storage

A migration `0008` cria o bucket `receipts` privado, com limite de 10 MB e MIME restrito. Confira
em **Storage** que o bucket **não** está público. As políticas de acesso já são criadas pela
migration.

## 7. Rodar localmente

```bash
npm install
npm run dev
```

Fluxo inicial:

1. Crie sua conta (com a função configurada, use um convite; em desenvolvimento, o cadastro está
   disponível pelo link de convite).
2. No primeiro acesso o app pede o nome da família → você vira administrador.
3. Convide os demais em **Família → Convites** e copie o link (o e-mail automático é opcional).
4. Crie a temporada em **Temporadas**, escolha os participantes e, se quiser, grupos reutilizáveis
   em **Grupos**.
5. O membro convidado aceita o link, entra na família e passa a ver a temporada. Despesas, saldos e
   acertos entram nas Etapas 3 e 4.

## 8. Deploy na Vercel

1. Importe o repositório na Vercel.
2. Framework: **Vite** (detectado automaticamente).
3. Build: `npm run build` · Output: `dist`.
4. Variáveis de ambiente: as mesmas do `.env.local`.
5. O `vercel.json` já configura rewrite de SPA, cache de assets e headers de segurança.

## 9. Checklist pós-deploy

- [ ] `npm run build` local sem erros.
- [ ] Login/logout funcionando no domínio de produção.
- [ ] Link de convite abrindo e aceitando; convite de outro e-mail é bloqueado.
- [ ] Administrador cria temporada, participantes e grupo; membro comum não consegue.
- [ ] Bucket privado e upload de teste bloqueado para outra família.
- [ ] Cadastro público desabilitado.
- [ ] (Opcional) Envio automático de convite configurado e testado.
- [ ] Redirect URLs contêm apenas domínios seus.

## Solução de problemas

| Sintoma | Causa provável | Correção |
| --- | --- | --- |
| Tela "Configuração necessária" | `.env.local` ausente/incompleto | Preencha e reinicie `npm run dev` |
| `Invalid login credentials` | Senha errada ou conta não confirmada | Confirme o e-mail / redefina a senha |
| Convite "inválido" | Token expirado, revogado ou já usado | Gere novo convite |
| `new row violates row-level security` | Operação sem vínculo/permissão | Verifique família, papel e status da temporada |
| `EXPENSE_SHARES_MISMATCH` | Partes não somam o valor | Reenvie a divisão completa |
| `SEASON_NOT_FOUND` / `FORBIDDEN` | Temporada de outra família ou usuário sem papel de admin | Verifique o vínculo e a função do usuário |
| "Você não tem permissão" ao criar usuário numa família gerenciada | Edge Function `create-family-member` desatualizada (sem a checagem de `owner_id`) | `npx supabase functions deploy create-family-member` |
| `permission denied for table ...` (42501) | Falta `GRANT` para `authenticated` | Aplique a migration `0010_grants.sql` |
| `SEASON_CLOSED` | Temporada encerrada | Reabra a temporada antes de alterar participantes |
| `EMAIL_NOT_CONFIGURED` | Edge Function sem chave do provedor | Configure os secrets ou use o link manual |
| Erro ao subir migration | Ordem incorreta ou arquivo parcial | Execute na ordem, do 0001 ao 0022 |
| Edge Function 401 | Função exige JWT e o header não foi enviado | O cliente envia `apikey` + `Authorization` com a anon key |

## Referências

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [DATABASE.md](DATABASE.md)
- [SECURITY.md](SECURITY.md)
