# Regras de negócio

Este documento é normativo: se a implementação divergir daqui, a implementação está errada.

## 1. Dinheiro

- Todo valor é inteiro em **centavos** (`BIGINT`). `R$ 1.234,56` = `123456`.
- Proibido `parseFloat`, `toFixed` ou qualquer aritmética monetária em ponto flutuante.
- Formatação de exibição: `Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })`.
- Entrada aceita `1.234,56`, `1234,56`, `R$ 1.234,56`, `1234.56`; rejeita zero, negativo e mais de
  duas casas decimais explícitas.
- Fuso padrão de exibição: `America/Sao_Paulo`. O banco guarda instantes em UTC.

## 2. Divisão de despesa

Uma despesa tem **um pagador** e **um ou mais participantes da divisão**.

- A divisão é **sempre igualitária**.
- O pagador **pode não participar** da divisão (ex.: pagou para os filhos).
- O valor individual é `amount_cents / n`, com o resto distribuído **1 centavo por vez**, do
  primeiro para o último participante, na ordem escolhida.
- Garantia: `soma(partes) === amount_cents` e diferença máxima de 1 centavo entre participantes.
- Mínimo: 1 participante; valor ≥ 1 centavo por participante.
- Não é permitido participante que não esteja **ativo na temporada**.
- Formas de seleção:
  1. todos os participantes da temporada;
  2. grupo salvo (filtrado pelos participantes ativos da temporada);
  3. seleção manual.

### Exemplos

`R$ 300,00`, pagador João, participantes João, Pedro, Maria, Ana, Carlos:

| Participante | Parte |
| --- | --- |
| João | R$ 60,00 |
| Pedro | R$ 60,00 |
| Maria | R$ 60,00 |
| Ana | R$ 60,00 |
| Carlos | R$ 60,00 |

`R$ 200,00` dividido por 5 = `4000` centavos cada.

`R$ 100,00` para 3 pessoas = `3334`, `3333`, `3333` (soma exata `10000`).

## 3. Saldos

Para cada participante da temporada:

```
SALDO        = TOTAL PAGO − TOTAL DEVIDO
SALDO LÍQUIDO = SALDO + ACERTOS CONFIRMADOS PAGOS − ACERTOS CONFIRMADOS RECEBIDOS
```

- `SALDO > 0` → tem a receber.
- `SALDO < 0` → precisa pagar.
- `SALDO = 0` → equilibrado.
- **A soma dos saldos de todos os participantes é sempre zero.**
- Despesas canceladas não entram no cálculo.
- Acertos **pendentes/contestados não reduzem** o saldo líquido; aparecem em colunas próprias.
- Acertos **confirmados** reduzem a dívida de quem pagou e o crédito de quem recebeu.
- Confirmar acerto **não altera** o histórico das despesas.

Exemplo:

| Pessoa | Pagou | Devia | Saldo |
| --- | --- | --- | --- |
| João | R$ 900,00 | R$ 500,00 | **+ R$ 400,00** |
| Pedro | R$ 100,00 | R$ 500,00 | **− R$ 400,00** |

## 4. Sugestão de transferências

Algoritmo guloso:

1. Separa credores (`saldo > 0`) e devedores (`saldo < 0`).
2. Ordena credores do maior para o menor e devedores do maior para o menor.
3. Casa devedor → credor com `min(dívida restante, crédito restante)`.
4. Repete até zerar todos.

Garantias:

- nunca sugere valor acima do saldo;
- nunca gera valor zero ou negativo;
- no máximo `N − 1` transferências para `N` pessoas com saldo;
- se todas forem aplicadas e confirmadas, todos os saldos terminam em zero.

Exemplo da especificação:

| Pessoa | Saldo |
| --- | --- |
| João | + R$ 400,00 |
| Maria | + R$ 200,00 |
| Pedro | − R$ 350,00 |
| Ana | − R$ 250,00 |

Sugestões: Pedro → João R$ 350,00; Ana → João R$ 50,00; Ana → Maria R$ 200,00.

## 5. Acertos

- Registro manual do pagamento (PIX) com pagador, recebedor e valor.
- Status: `pending`, `confirmed`, `contested`, `cancelled`.
- **Somente o recebedor confirma** o recebimento (administrador pode intervir).
- `confirmed` exige `confirmed_by` e `confirmed_at` no banco.
- Pendente **não** quita a dívida.
- Cancelado/contestado não entra em nenhum saldo, apenas no histórico.
- Valores: `> 0`, pagador ≠ recebedor, ambos participantes da temporada.

## 6. Temporadas

- Status: `planned` (planejada), `active` (em andamento), `closed` (encerrada).
- Uma temporada encerrada **não aceita** novas despesas nem novos acertos (RLS bloqueia).
- Encerrar não apaga nem altera valores: o histórico permanece legível.
- Reabrir é uma ação administrativa auditada.
- Cada temporada tem participantes independentes; a mesma pessoa pode estar em várias.
- Criar, editar, encerrar, reabrir e excluir temporada é exclusivo de **administradores**.
- Toda temporada nasce com pelo menos 1 participante ativo.
- Remover participante é lógico (`status = removed`) e **não apaga** despesas, partes ou acertos.
- Despesas de participante removido continuam válidas e contam no saldo histórico dele.
- Temporada encerrada **não permite** adicionar/remover participantes até ser reaberta.
- **Encerrar** mantém a temporada no histórico, com despesas, comprovantes, saldos e acertos
  consultáveis.
- **Excluir** é definitivo: remove a temporada e apaga junto despesas, comprovantes, cotas,
  acertos, sugestões, subgastos e vínculos. Use apenas para corrigir uma temporada criada por
  engano; para preservar o histórico, encerre.

## 7. Grupos de divisão

- Pertencem à família, reutilizáveis entre temporadas.
- Criar, editar e excluir grupo é exclusivo de **administradores**; membros apenas consultam.
- Todo grupo tem pelo menos 1 integrante ativo da família.
- Ao aplicar um grupo em uma despesa:
  1. verificar quais integrantes participam ativamente da temporada;
  2. mostrar a lista efetiva;
  3. permitir conferência e ajuste antes de salvar;
  4. nunca incluir automaticamente quem não participa da temporada.
- Grupo vazio ou sem interseção com a temporada não pode ser aplicado.

### Subgastos da temporada

- Um subgasto (ex.: “Cerveja”) divide os lançamentos apenas entre as famílias escolhidas nele.
- Criar, renomear e excluir subgasto é exclusivo do **administrador organizador** da temporada.
- Ao excluir um subgasto com lançamentos, o administrador confirma o aviso e os lançamentos
  vinculados são apagados junto com seus comprovantes. Não há cancelamento lógico nesse fluxo.
- Despesas sem subgasto continuam no rateio geral entre todas as famílias participantes.

## 8. Despesas

- Campos obrigatórios: descrição, valor > 0, data, pagador, ≥ 1 participante.
- Categoria opcional (padrão global ou da família).
- Comprovante opcional, múltiplos arquivos, bucket privado.
- Criação é transacional: despesa + partes gravam juntas ou nada é gravado.
- Cancelamento é lógico (`status = cancelled`), preservando a linha e a auditoria.
- Edição:
  - administrador pode editar qualquer despesa da temporada;
  - membro pode editar as próprias despesas enquanto a temporada não estiver encerrada;
  - alterar valor exige reenviar todas as partes somando o novo valor (invariante no COMMIT).
- Exclusão física de despesa: proibida; o fluxo normal é o cancelamento lógico.
- Exceção administrativa: ao **excluir um subgasto** ou a **temporada inteira**, o
  administrador organizador apaga fisicamente os lançamentos vinculados (e seus comprovantes).
  Membros e representantes de outras famílias não podem executar essa exclusão.

## 9. Família, papéis e usuários

- **Administrador:** é o dono da família (`families.owner_id`). Cria representantes e membros,
  gerencia família, convites, temporadas, participantes, grupos, categorias, acertos e auditoria;
  pode editar/cancelar despesas. Vê pagos/devidos e acertos de todos. O dono administra mesmo sem
  ter vínculo ativo em `family_members`.
- **Organizador x participante:** ao criar uma família gerenciada (`create_managed_family`), o
  organizador não entra como membro. Ele cadastra o representante e os membros, mas só participa do
  rateio/saldos na família em que tiver vínculo ativo (normalmente a própria família).
  Criar família gerenciada exige ser dono, admin ou representante ativo de alguma família — membro
  comum não cria família (a primeira família dele nasce no onboarding, via `create_family`).
- **Representante:** representante da família. Cria e gerencia membros (remover/reativar), mas não
  altera papéis nem cria outros representantes. Vê pagos/devidos e acertos de todos.
- **Membro:** consulta, registra despesas, anexa comprovantes, consulta saldos, registra acertos e
  confirma recebimentos. Vê apenas o próprio saldo e os acertos em que participa; o total gasto da
  temporada e o log de despesas continuam visíveis para acompanhar as compras.
- **Cadastro pelo app:** o administrador cria representantes e membros; o representante cria apenas
  membros. A Edge Function `create-family-member` usa `service_role` no servidor, confere o papel de
  quem chama e cria a conta com o e-mail técnico do celular. Se o celular já tiver conta, ela é
  apenas vinculada à família.
- **Cadastro público desativado:** fora do fluxo acima, só entra quem aceita um convite.
- Convite: e-mail único, token de uso único, validade de 1 a 30 dias (padrão 7), revogável.
- Só administradores criam, listam e revogam convites; o link bruto aparece **uma única vez**.
- O aceite exige que o e-mail da conta seja exatamente o e-mail convidado.
- Convite aceito não pode ser reutilizado; novo convite revoga o pendente anterior do mesmo e-mail.
- O dono da família é imutável. Enquanto tiver vínculo ativo, precisa ser `admin`; pode sair da
  família (`status = removed`) sem perder a administração via `owner_id`.
- O último administrador ativo (que não seja o dono) não pode ser rebaixado nem removido.
- Remover membro é lógico (`status = removed`): ele perde acesso imediatamente, mas o histórico de
  despesas e saldos é preservado.

## 10. Auditoria

Toda alteração em despesa, divisão, comprovante, acerto, temporada, participante, grupo, família e
convite gera linha em `audit_logs` com:

- família, usuário (quando houver), ação (`tabela.operacao`), entidade e id;
- estado anterior e posterior em JSON;
- data/hora.

Somente administradores leem a auditoria. Ninguém escreve nela diretamente.
