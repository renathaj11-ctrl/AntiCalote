/**
 * Motor financeiro (espelho cliente).
 *
 * A fonte de verdade é o backend (funções SQL em `supabase/migrations`).
 * Este módulo existe para:
 *  1. pré-visualizar a divisão antes de salvar (exigência de UX);
 *  2. validar invariantes no cliente (soma das partes, soma dos saldos = 0);
 *  3. ser testado automaticamente sem depender de um banco em execução.
 *
 * Nenhum saldo exibido como oficial deve vir daqui: a UI usa as RPCs do Supabase.
 */

export type ExpenseInput = {
  amountCents: number;
  payerId: string;
  participants: ReadonlyArray<{ memberId: string; shareCents: number }>;
};

export type SettlementInput = {
  payerId: string;
  receiverId: string;
  amountCents: number;
  status: "pending" | "confirmed" | "contested" | "cancelled";
};

export type MemberBalance = {
  memberId: string;
  paidCents: number;
  owedCents: number;
  /** Saldo econômico das despesas: pago - devido. */
  balanceCents: number;
  sentConfirmedCents: number;
  receivedConfirmedCents: number;
  pendingSentCents: number;
  pendingReceivedCents: number;
  /** Saldo após acertos confirmados (ignora pendentes). */
  netBalanceCents: number;
};

export type Transfer = {
  payerId: string;
  receiverId: string;
  amountCents: number;
};

function assertExpenseConsistency(expense: ExpenseInput): void {
  if (!Number.isSafeInteger(expense.amountCents) || expense.amountCents <= 0) {
    throw new Error("Despesa inválida: valor deve ser inteiro positivo em centavos.");
  }
  if (expense.participants.length === 0) {
    throw new Error("Despesa inválida: nenhum participante na divisão.");
  }
  const shares = expense.participants.map((participant) => participant.shareCents);
  const total = shares.reduce((sum, value) => sum + value, 0);
  if (total !== expense.amountCents) {
    throw new Error(
      `Divisão inconsistente: partes somam ${total} centavos, despesa vale ${expense.amountCents}.`,
    );
  }
  if (shares.some((share) => !Number.isSafeInteger(share) || share <= 0)) {
    throw new Error("Divisão inválida: cada parte deve ser um inteiro positivo em centavos.");
  }
}

/**
 * Calcula saldos por participante.
 *
 * SALDO = TOTAL PAGO - TOTAL DEVIDO
 * Positivo: tem a receber. Negativo: precisa pagar. Zero: equilibrado.
 */
export function computeBalances(
  memberIds: readonly string[],
  expenses: readonly ExpenseInput[],
  settlements: readonly SettlementInput[] = [],
): MemberBalance[] {
  const balances = new Map<string, MemberBalance>();

  const ensure = (memberId: string): MemberBalance => {
    let entry = balances.get(memberId);
    if (!entry) {
      entry = {
        memberId,
        paidCents: 0,
        owedCents: 0,
        balanceCents: 0,
        sentConfirmedCents: 0,
        receivedConfirmedCents: 0,
        pendingSentCents: 0,
        pendingReceivedCents: 0,
        netBalanceCents: 0,
      };
      balances.set(memberId, entry);
    }
    return entry;
  };

  for (const memberId of memberIds) ensure(memberId);

  for (const expense of expenses) {
    assertExpenseConsistency(expense);

    // O pagador pode não participar da divisão; ele ainda assim entra no saldo.
    ensure(expense.payerId).paidCents += expense.amountCents;

    for (const participant of expense.participants) {
      ensure(participant.memberId).owedCents += participant.shareCents;
    }
  }

  for (const settlement of settlements) {
    if (!Number.isSafeInteger(settlement.amountCents) || settlement.amountCents <= 0) {
      throw new Error("Acerto inválido: valor deve ser inteiro positivo em centavos.");
    }

    const payer = ensure(settlement.payerId);
    const receiver = ensure(settlement.receiverId);

    if (settlement.status === "confirmed") {
      payer.sentConfirmedCents += settlement.amountCents;
      receiver.receivedConfirmedCents += settlement.amountCents;
    } else if (settlement.status === "pending" || settlement.status === "contested") {
      payer.pendingSentCents += settlement.amountCents;
      receiver.pendingReceivedCents += settlement.amountCents;
    }
  }

  const result = Array.from(balances.values()).map((entry) => {
    entry.balanceCents = entry.paidCents - entry.owedCents;
    // Acertos confirmados quitam parte da dívida: quem pagou reduz o que deve,
    // quem recebeu reduz o que tem a receber. Pendentes não alteram o saldo.
    entry.netBalanceCents =
      entry.balanceCents + entry.sentConfirmedCents - entry.receivedConfirmedCents;
    return entry;
  });

  const total = result.reduce((sum, entry) => sum + entry.balanceCents, 0);
  if (total !== 0) {
    throw new Error(`Invariante violada: soma dos saldos deveria ser 0, mas é ${total}.`);
  }

  return result.sort((a, b) => a.memberId.localeCompare(b.memberId));
}

/** Soma dos saldos: sempre 0 quando todas as despesas estão íntegras. */
export function sumNetBalances(balances: readonly MemberBalance[]): number {
  return balances.reduce((sum, entry) => sum + entry.netBalanceCents, 0);
}

/**
 * Sugere transferências para zerar os saldos.
 *
 * Algoritmo guloso: ordena credores e devedores pelo maior valor e casa
 * devedor -> credor com `min(dívida, crédito)`. Nunca sugere acima do saldo,
 * nunca gera valor zero/negativo e produz no máximo N-1 transferências.
 */
export function suggestTransfers(balances: ReadonlyArray<Pick<MemberBalance, "memberId" | "netBalanceCents">>): Transfer[] {
  const creditors = balances
    .filter((entry) => entry.netBalanceCents > 0)
    .map((entry) => ({ id: entry.memberId, remaining: entry.netBalanceCents }))
    .sort((a, b) => b.remaining - a.remaining || a.id.localeCompare(b.id));

  const debtors = balances
    .filter((entry) => entry.netBalanceCents < 0)
    .map((entry) => ({ id: entry.memberId, remaining: -entry.netBalanceCents }))
    .sort((a, b) => b.remaining - a.remaining || a.id.localeCompare(b.id));

  const transfers: Transfer[] = [];
  let creditorIndex = 0;
  let debtorIndex = 0;

  while (creditorIndex < creditors.length && debtorIndex < debtors.length) {
    const creditor = creditors[creditorIndex]!;
    const debtor = debtors[debtorIndex]!;
    const amount = Math.min(creditor.remaining, debtor.remaining);

    if (amount > 0) {
      transfers.push({ payerId: debtor.id, receiverId: creditor.id, amountCents: amount });
      creditor.remaining -= amount;
      debtor.remaining -= amount;
    }

    if (creditor.remaining === 0) creditorIndex += 1;
    if (debtor.remaining === 0) debtorIndex += 1;
  }

  return transfers;
}
