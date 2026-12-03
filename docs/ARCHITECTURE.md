# Arquitetura

## Visão geral

```
┌──────────────────────────── Navegador (React SPA) ────────────────────────────┐
│  Rotas protegidas → AppShell → páginas                                        │
│  TanStack Query (cache) · React Hook Form + Zod (entrada)                     │
│  Motor financeiro espelho (prévia e invariantes)                              │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ HTTPS · JWT do Supabase Auth
┌───────────────────────────────────▼───────────────────────────────────────────┐
│                              Supabase                                        │
│  Auth (e-mail/senha, convites, recuperação)                                  │
│  PostgreSQL + RLS (fonte de verdade das regras e dos valores)                 │
│    ├── funções SECURITY DEFINER com search_path fixo                          │
│    ├── constraint triggers (soma das partes, integridade)                     │
│    └── triggers de auditoria                                                  │
│  Storage privado `receipts` (URLs assinadas)                                  │
│  Edge Functions: invite-signup (conta por convite) e send-invitation (e-mail) │
└───────────────────────────────────────────────────────────────────────────────┘
```

O frontend **nunca** é fonte de verdade financeira. Ele calcula apenas a prévia da divisão para o
usuário conferir antes de salvar. Saldos oficiais vêm de `season_balances()`; sugestões oficiais
vêm de `settlement_suggestions()`.

## Camadas do frontend

```
src/
├── components/           # design system interno, sem regra de negócio
│   ├── brand.tsx
│   └── ui/               # button, card, input, feedback, layout, toast, dialog
├── features/
│   ├── auth/
│   │   ├── auth-context.tsx      # sessão, perfil, login/logout/reset
│   │   ├── route-guards.tsx      # RequireAuth / RequireGuest
│   │   ├── auth-layout.tsx       # layout público
│   │   ├── auth-errors.ts        # tradução de erros do Supabase e RPCs
│   │   └── *-page.tsx            # login, register, forgot, reset, invite
│   ├── app/
│   │   ├── app-shell.tsx         # sidebar (desktop) + bottom nav (mobile)
│   │   ├── use-family.ts         # contexto da família ativa
│   │   ├── use-family-admin.ts   # membros, convites e categorias
│   │   ├── use-seasons.ts        # temporadas, participantes e mutações
│   │   ├── use-groups.ts         # grupos de divisão
│   │   ├── season-form-modal.tsx # criar/editar temporada
│   │   ├── group-form-modal.tsx  # criar/editar grupo
│   │   ├── season-tool-shell.tsx # casca das telas por temporada
│   │   └── *-page.tsx
│   └── system/                   # config ausente, 404
├── lib/
│   ├── env.ts                    # variáveis VITE_* e mensagens de falta
│   ├── supabase.ts               # singleton do cliente
│   ├── database.types.ts         # tipos manuais do schema
│   ├── money.ts                  # BRL ↔ centavos, divisão com resto
│   ├── finance.ts                # saldos e sugestões (espelho)
│   └── format.ts                 # datas pt-BR, status, fuso
└── app.tsx / main.tsx            # providers + rotas
```

Regra de organização: página orquestra, hook acessa dados, `lib` calcula, componente desenha.
Nenhuma página fala com o banco sem passar por um hook/serviço.

## Fluxos principais

### Autenticação

1. `AuthProvider` restaura a sessão (`getSession`) e assina `onAuthStateChange`.
2. Carrega `profiles` do usuário; se ausente, cria (fallback do trigger `handle_new_user`).
3. `RequireAuth` redireciona para `/login?redirect=<destino>` sem perder a rota original.
4. `RequireGuest` impede que usuário logado veja login/cadastro, preservando `?redirect=`.

### Convite

```
Admin → create_invitation(family, email) → token em claro (retornado uma vez)
      → link /invite/<token> entregue ao convidado
Convidado → invitation_preview(token) [anon] → nome da família + e-mail
          → signUp(email do convite) → accept_invitation(token)
          → valida hash, expiração, status e e-mail do JWT
          → cria/reativa family_member
```

O banco guarda apenas `sha256(token)`. O token não é recuperável depois.

### Temporada e grupos (Etapa 2)

```
Admin → create_season(family_id, dados, member_ids[])  [uma transação]
      → update_season(...) / set_season_members(...)
      → create_expense_group / update_expense_group
Membro → lê temporada, participantes e grupos (RLS por família)
```

As RPCs revalidam `is_family_admin`, o vínculo dos membros com a família e o estado da temporada.
`set_season_members` marca como `removed` quem saiu, sem apagar despesas/saldos históricos.

### Despesa (Etapa 3)

Operação transacional: `create_expense` insere `expenses` + `expense_members` no mesmo commit. A
constraint trigger `expense_members_share_total` (DEFERRABLE INITIALLY DEFERRED) valida no COMMIT
que `sum(share_cents) = amount_cents`; qualquer inconsistência desfaz tudo. `update_expense`,
`cancel_expense`, `attach_expense_receipt` e `delete_expense_receipt` revalidam permissão
(criador/admin), temporada aberta e vínculo dos comprovantes com a família, gravando auditoria.

### Saldos (Etapa 4)

`season_balances(season_id)` retorna, por participante:

| Coluna | Significado |
| --- | --- |
| `paid_cents` | Total pago em despesas ativas |
| `owed_cents` | Total devido nas divisões |
| `balance_cents` | `paid - owed` (saldo econômico) |
| `sent_confirmed_cents` | Acertos confirmados que pagou |
| `received_confirmed_cents` | Acertos confirmados que recebeu |
| `pending_sent_cents` | Acertos pendentes/contestados que pagou |
| `pending_received_cents` | Acertos pendentes/contestados a receber |
| `net_balance_cents` | `balance + sent_confirmed - received_confirmed` |

Pendentes **não** entram em `net_balance_cents`.

A visibilidade é aplicada no banco (migration 0016): o cálculo completo fica em
`season_balances_all()` (sem acesso de cliente) e a RPC pública devolve todos os participantes
apenas para o representante ou administrador. Membro comum recebe somente o próprio saldo. Pelo mesmo
motivo, `settlement_suggestions()` devolve ao membro apenas as transferências em que ele é pagador,
e a política de `settlements` restringe a leitura a pagador, recebedor ou admin.

## Decisões arquiteturais

| Decisão | Motivo |
| --- | --- |
| RLS como única barreira de autorização | O cliente é público; qualquer um pode chamar a API com a anon key. |
| Helpers `SECURITY DEFINER` para checar vínculo | Evita recursão infinita de políticas em `family_members`. |
| Dinheiro em `BIGINT` centavos | Elimina erro de arredondamento de ponto flutuante. |
| Remoção lógica (`status`, `deleted_at`) | Histórico financeiro e auditoria nunca podem desaparecer. |
| Funções SQL para leitura financeira | Uma única implementação, usada por todas as telas. |
| RPCs transacionais para operações multi-tabela | Temporada+participantes e grupo+integrantes nunca ficam pela metade. |
| Guard triggers além do RLS | O RLS diz quem escreve; as guardas dizem o que pode ser escrito. |
| Espelho do motor no cliente | Prévia instantânea e testes sem banco; nunca substitui o backend. |
| Uma família ativa no MVP | `family_members` já é N:N; trocar de família não exige migration. |
| Sem cadastro público | Acesso somente por convite, reduzindo superfície de ataque. |

## Deploy

- **Vercel:** build `npm run build`, saída `dist`, rewrite SPA em `vercel.json`.
- **Supabase:** migrations 0001–0012 aplicadas; Auth com signup desabilitado; bucket privado;
  Edge Functions `invite-signup` e `send-invitation` (esta última requer provedor de e-mail).
- Variáveis públicas apenas no painel da Vercel (`VITE_*`).
- Nenhum segredo no repositório.

## Acessibilidade e mobile

- Navegação inferior fixa no celular, sidebar a partir de `lg`.
- Alvos de toque ≥ 40 px, botões grandes em formulários.
- Foco visível, `aria-invalid`, `aria-busy` e mensagens de erro associadas aos campos.
- `pb-safe`/`pt-safe` respeitam a área segura do iPhone.
