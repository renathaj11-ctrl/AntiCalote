# AntiCalote

Aplicativo web de gestão financeira familiar para temporadas na casa de praia — Natal, Ano Novo,
férias, verão e Carnaval. Registra despesas, guarda comprovantes, divide os valores e calcula
quanto cada pessoa pagou, quanto deve e como acertar as contas.

> **Status:** Etapas 1 a 4 concluídas. Autenticação, schema completo, RLS, motor financeiro em SQL,
> famílias, convites, temporadas, participantes, grupos, despesas com comprovantes, saldos e acertos
> funcionam de ponta a ponta. O dashboard financeiro completo e os relatórios entram na Etapa 5.

---

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React 19 + TypeScript + Vite |
| Estilo | Tailwind CSS v4 (tema próprio, mobile first) |
| Componentes | UI própria inspirada em shadcn/ui + Lucide Icons |
| Rotas | React Router |
| Dados no cliente | TanStack Query |
| Formulários | React Hook Form + Zod |
| Backend | Supabase (PostgreSQL, Auth, Storage) |
| Regras financeiras | Funções SQL transacionais + RLS |
| Testes | Vitest (cliente) + PGlite (migrations reais) |
| Deploy | Vercel (SPA) + Supabase |

---

## Como rodar

```bash
npm install
cp .env.example .env.local     # Windows: copy .env.example .env.local
# preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm run dev
```

Sem as variáveis do Supabase o app **não** mostra tela branca: exibe uma página de configuração
com o passo a passo. Veja [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

### Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Typecheck + build de produção |
| `npm run preview` | Serve o build local |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Testes do motor financeiro (Vitest) |
| `npm run db:validate` | Aplica as migrations em PostgreSQL WASM e roda 114 verificações |
| `npm run smoke` | Teste de integração contra um projeto Supabase real (exige service_role no ambiente) |
| `npm run test:all` | Vitest + validação das migrations |
| `npm run icons` | Regenera os ícones do PWA |

---

## O que já funciona

- **Autenticação completa:** login, logout, sessão persistida, recuperação de senha, cadastro
  exclusivamente por convite, proteção de rotas com preservação do destino.
- **Onboarding de família:** o primeiro usuário cria a família e vira administrador (RPC
  `create_family`).
- **Convites:** geração de token de uso único (hash SHA-256 no banco), preview público do convite,
  aceite validando o e-mail do usuário logado, expiração, revogação e troca de conta quando o e-mail
  não corresponde. O envio por e-mail é opcional (Edge Function `send-invitation`); sem provedor
  configurado o link aparece para cópia manual.
- **Família e papéis:** administrador, representante e membro; o admin cria representantes e
  membros, o representante cria membros, com remoção lógica e proteção do dono e do último admin
  (também no banco). Categorias personalizadas por família.
- **Temporadas:** criação com participantes, edição de nome/período/situação, encerramento e
  reabertura auditados. Temporada encerrada bloqueia troca de participantes e novas despesas.
- **Subgastos:** grupos de rateio por temporada (ex.: "Cerveja") com um subconjunto das famílias.
  Despesas do subgasto são divididas apenas entre as famílias dele; as demais seguem o rateio geral.
- **Participantes:** seleção por temporada, remoção lógica e histórico preservado.
- **Grupos de divisão:** criação, edição, exclusão e integrantes validados contra a família.
- **Despesas:** criação, edição e cancelamento transacionais (despesa + divisão no mesmo commit),
  divisão entre todos/grupo/manual com ajuste de centavos, filtros por período, categoria, pagador e
  participante, comprovantes no bucket privado com URL assinada e histórico de alterações.
- **Saldos:** tela com pago, devido, acertos pendentes/confirmados e saldo líquido. Administrador e
  representante veem todos os participantes; os demais membros veem o próprio saldo e o total gasto.
- **Acertos:** transferências sugeridas, registro de PIX, confirmação pelo recebedor, contestação e
  cancelamento auditado. Acerto pendente não quita a dívida; confirmado entra no saldo líquido.
- **Schema completo:** 16 tabelas com UUID, FKs `RESTRICT`, índices, constraints, timestamps,
  soft delete/cancelamento e auditoria.
- **RLS + GRANTs + guardas:** isolamento por família, administração restrita, bucket privado de
  comprovantes e triggers que impedem estados impossíveis.
- **Motor financeiro no banco:** `season_balances()` e `settlement_suggestions()` em centavos
  inteiros, com invariantes testadas e visibilidade financeira aplicada no servidor.
- **Motor espelhado no cliente:** prévia de divisão, arredondamento de centavos e sugestões de
  transferência cobertos por testes.
- **PWA instalável:** manifest, ícones (inclusive maskable), service worker com precache do app e
  fallback de navegação para funcionar offline.

## O que ainda não está implementado

- Dashboard financeiro completo (por categoria, período e ranking), relatório imprimível/PDF,
  tela de encerramento da temporada e testes end-to-end — escopo da Etapa 5.

O envio automático de e-mail do convite está implementado no código, mas depende de provedor
(Resend) e deploy da Edge Function; sem isso o fluxo manual por link continua funcionando.

O detalhamento está em [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md).

---

## Estrutura

```
src/
  components/          # UI reutilizável (botão, card, input, feedback, layout, toast)
  features/
    auth/              # contexto, telas, guards, tradução de erros
    app/               # shell, dashboard, temporadas, família, grupos, ajustes
    system/            # configuração ausente, 404
  lib/                 # supabase, tipos do banco, dinheiro, motor financeiro, formato
supabase/migrations/   # 22 migrations SQL versionadas
scripts/               # validação das migrations, smoke test e geração de ícones
docs/                  # arquitetura, banco, regras, segurança, ambiente, plano
```

---

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md)
- [Banco de dados](docs/DATABASE.md)
- [Regras de negócio](docs/BUSINESS_RULES.md)
- [Segurança](docs/SECURITY.md)
- [Ambiente e deploy](docs/ENVIRONMENT.md)
- [Plano de desenvolvimento](docs/DEVELOPMENT_PLAN.md)

---

## Princípios inegociáveis

1. **Dinheiro é inteiro em centavos.** Nenhuma conta usa ponto flutuante.
2. **A soma das partes é exatamente o valor da despesa.**
3. **A soma dos saldos de uma temporada é sempre zero.**
4. **Autorização é validada no banco**, nunca apenas na interface.
5. **Nada é apagado:** despesas são canceladas, participantes são removidos logicamente.
6. **Toda alteração financeira é auditada.**
