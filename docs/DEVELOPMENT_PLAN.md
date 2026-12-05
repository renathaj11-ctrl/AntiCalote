# Plano de desenvolvimento

Cinco etapas. Nenhuma etapa é considerada concluída por ter apenas interface: critérios de
aceitação incluem typecheck, build, testes e comportamento real no banco.

---

## Etapa 1 — Fundação ✅ CONCLUÍDA

**Objetivo:** projeto executável, banco completo, autenticação e base de segurança.

- [x] Inspeção da pasta e definição da stack
- [x] Vite + React + TypeScript + Tailwind v4 + tema visual (verde/azul-marinho)
- [x] Estrutura por features (`auth`, `app`, `system`) e `lib`
- [x] Integração Supabase (cliente singleton + validação de env)
- [x] 9 migrations: 16 tabelas, enums, índices, constraints, triggers
- [x] RLS em todas as tabelas acessíveis pelo cliente
- [x] Helpers `SECURITY DEFINER` com `search_path` fixo
- [x] Funções de saldo e sugestão de transferências
- [x] Trigger de perfil (`handle_new_user`)
- [x] RPCs de família e convite (`create_family`, `create_invitation`, `invitation_preview`,
      `accept_invitation`)
- [x] Bucket privado `receipts` + políticas
- [x] Autenticação: login, logout, sessão, recuperação, reset, convite
- [x] Guards de rota + preservação de destino + proteção contra open redirect
- [x] Layout autenticado (sidebar desktop / bottom nav mobile)
- [x] Onboarding de família
- [x] Rotas de todas as etapas criadas e protegidas, com aviso honesto do que falta
- [x] Motor financeiro espelho + 21 testes (Vitest)
- [x] Validação real das migrations (PGlite) com 31 verificações
- [x] PWA: manifest, ícones, tema, `robots.txt`
- [x] Documentação completa + `.env.example`

**Critérios de aceitação atendidos:** `npm run typecheck`, `npm run build`, `npm test` e
`npm run db:validate` verdes.

**Pendência de configuração externa:** projeto Supabase real, chaves no `.env.local`, deploy da
Edge Function `invite-signup` e desabilitação do cadastro público.

---

## Etapa 2 — Família, convites, temporadas, participantes e grupos ✅ CONCLUÍDA

**Objetivo:** todas as entidades organizacionais funcionando de ponta a ponta.

- [x] CRUD de temporadas (criar, editar, encerrar, reabrir e excluir) com RPCs auditadas
- [x] Gestão de participantes da temporada (adicionar, remover logicamente)
- [x] CRUD de grupos e integrantes
- [x] Tela de convites no app: criar, listar status, revogar, copiar link
- [x] Edge Function de envio de e-mail do convite (`send-invitation`, Resend) — implementada
- [x] Gestão de membros: promover/rebaixar admin, remover logicamente
- [x] Categorias personalizadas por família
- [x] Testes de RLS para cada operação administrativa (PGlite + smoke real)
- [x] Migrations 0010–0012: GRANTs, guardas de integridade e RPCs transacionais
- [x] Verificação manual da UI: admin cria temporada/grupo/convite; membro aceita e vê a família

**Critérios de aceitação atendidos:** `npm run typecheck`, `npm run build`, `npm test`,
`npm run db:validate` (53/53) e `npm run smoke` (31/31 no projeto real).

**Pendência de configuração externa:** deploy da Edge Function `send-invitation` e secrets do
provedor de e-mail. Sem isso, o convite funciona pelo link copiado manualmente.

---

## Etapa 3 — Despesas, comprovantes, divisões e histórico

**Objetivo:** registrar despesas reais com integridade financeira.

- [x] RPC transacional `create_expense` (despesa + partes + comprovante)
- [x] RPC `update_expense` e `cancel_expense` com auditoria
- [x] Formulário mobile first com prévia do valor individual
- [x] Seleção de divisão: todos / grupo / manual, com filtro de participantes ativos
- [x] Upload de comprovante (câmera/galeria) no bucket privado
- [x] Exibição por URL assinada
- [x] Listagem com filtros (data, categoria, pagador, participante, grupo, valor)
- [x] Detalhe com histórico de alterações
- [x] Testes de soma das partes e de bloqueio em temporada encerrada

**Aceitação:** despesa de R$ 300 dividida entre 5 grava 5 partes de R$ 60; divisão inconsistente
não grava nada; membro não edita despesa alheia; temporada encerrada bloqueia lançamentos.

**Critérios de aceitação atendidos:** `npm run typecheck`, `npm run build`, `npm test`,
`npm run db:validate` (73/73).

---

## Etapa 4 — Motor financeiro, saldos e acertos

**Objetivo:** responder “quem deve quanto para quem” com precisão.

- [x] Tela de saldos consumindo `season_balances`
- [x] Separação visual: saldo econômico, pendentes, confirmados, saldo líquido
- [x] Tela de acertos com sugestões de `settlement_suggestions`
- [x] Registro manual de pagamento
- [x] Confirmação pelo recebedor e contestação
- [x] Cancelamento com auditoria
- [x] Indicador de “saldos fechados” quando tudo estiver zerado
- [x] Testes de conciliação e de pendente ≠ quitado

**Aceitação:** exemplo João +400 / Pedro −400 reproduzido na tela; confirmar acerto zera os saldos;
pendente não altera o saldo líquido; soma dos saldos sempre zero.

**Critérios de aceitação atendidos:** `npm run typecheck`, `npm run build`, `npm test`,
`npm run db:validate` (73/73), incluindo visibilidade: membro comum vê apenas o próprio saldo e os
acertos em que participa; representante vê todos.

---

## Etapa 5 — Dashboard, relatórios, PWA e testes finais

**Objetivo:** fechar a experiência e a operação da temporada.

- [ ] Dashboard com totais, por categoria, por período, ranking de pagamentos
- [ ] Resumo individual (pago, devido, saldo, despesas em que participou)
- [ ] Tela de encerramento com totais, saldos e pendências
- [ ] Relatório imprimível (base para PDF futuro)
- [ ] Auditoria visual para administradores
- [ ] Revisão de acessibilidade e performance
- [ ] Testes end-to-end do fluxo completo
- [ ] Documentação final atualizada

**Aceitação:** uma temporada completa pode ser criada, lançada, conciliada e encerrada sem
intervenção manual no banco; relatório bate com os saldos oficiais.

---

## Funcionalidades futuras (fora do MVP, arquitetura preparada)

1. **Leitura automática de notas (OCR/IA):** upload → extração de estabelecimento, data e total →
   confirmação humana → criação da despesa. A tabela `expense_receipts` e o bucket já suportam.
2. **Relatórios PDF:** fechamento, despesas, participantes, saldos e transferências.
3. **WhatsApp Cloud API:** recebimento de notas, identificação do remetente, despesa pendente de
   confirmação. Exigirá tabela de vínculo telefone↔família e Edge Function.

Nenhuma dessas integrações foi adicionada agora, para não gerar custo ou complexidade sem uso.

---

## Definition of Done (todas as etapas)

1. `npm run typecheck` sem erros.
2. `npm run build` sem erros.
3. `npm test` verde.
4. `npm run db:validate` verde quando houver mudança de schema.
5. Regra de negócio validada no backend, não só na UI.
6. Documentação atualizada (`README`, `docs/*`).
7. Nenhum dado fictício apresentado como real; nenhum botão sem ação.
