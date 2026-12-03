import { describe, expect, it } from "vitest";
import {
  computeBalances,
  suggestTransfers,
  sumNetBalances,
  type ExpenseInput,
  type SettlementInput,
} from "./finance";
import { formatBRL, parseBRLToCents, splitAmountCents, sumCents } from "./money";

const members = ["ana", "carlos", "joao", "maria", "pedro"];

function participants(ids: readonly string[], amountCents: number) {
  const shares = splitAmountCents(amountCents, ids.length);
  return ids.map((memberId, index) => ({ memberId, shareCents: shares[index]! }));
}

describe("splitAmountCents", () => {
  it("divide exatamente quando não há resto", () => {
    expect(splitAmountCents(10000, 4)).toEqual([2500, 2500, 2500, 2500]);
  });

  it("distribui o resto de 1 centavo sem perder nem criar centavos", () => {
    const shares = splitAmountCents(10000, 3);
    expect(shares).toEqual([3334, 3333, 3333]);
    expect(sumCents(shares)).toBe(10000);
  });

  it("distribui restos maiores que 1 centavo", () => {
    const shares = splitAmountCents(1001, 7);
    expect(sumCents(shares)).toBe(1001);
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
  });

  it("exemplo da especificação: R$ 300 para 5 pessoas", () => {
    const shares = splitAmountCents(30000, 5);
    expect(shares).toEqual([6000, 6000, 6000, 6000, 6000]);
  });

  it("exemplo da especificação: R$ 200 para 5 pessoas", () => {
    expect(sumCents(splitAmountCents(20000, 5))).toBe(20000);
  });

  it("aceita um único participante", () => {
    expect(splitAmountCents(999, 1)).toEqual([999]);
  });

  it("rejeita divisão impossível (menos de 1 centavo por pessoa)", () => {
    expect(() => splitAmountCents(2, 3)).toThrow();
  });

  it("rejeita valores zero ou negativos", () => {
    expect(() => splitAmountCents(0, 2)).toThrow();
    expect(() => splitAmountCents(-100, 2)).toThrow();
  });
});

describe("parseBRLToCents e formatBRL", () => {
  it("interpreta formatos brasileiros", () => {
    expect(parseBRLToCents("1.234,56")).toBe(123456);
    expect(parseBRLToCents("R$ 1.234,56")).toBe(123456);
    expect(parseBRLToCents("1234,56")).toBe(123456);
    expect(parseBRLToCents("1234.56")).toBe(123456);
    expect(parseBRLToCents("12")).toBe(1200);
    expect(parseBRLToCents("0,05")).toBe(5);
  });

  it("rejeita valores inválidos", () => {
    expect(parseBRLToCents("")).toBeNull();
    expect(parseBRLToCents("0")).toBeNull();
    expect(parseBRLToCents("-10,00")).toBeNull();
    expect(parseBRLToCents("abc")).toBeNull();
    expect(parseBRLToCents("1,234")).toBeNull();
  });

  it("formata em reais", () => {
    const normalize = (value: string) => value.replace(/\u00a0/g, " ");
    expect(normalize(formatBRL(123456))).toBe("R$ 1.234,56");
    expect(normalize(formatBRL(5))).toBe("R$ 0,05");
    expect(normalize(formatBRL(0))).toBe("R$ 0,00");
  });
});

describe("computeBalances", () => {
  it("despesa com um participante que também pagou fica zerada", () => {
    const [balance] = computeBalances(
      ["joao"],
      [{ amountCents: 4590, payerId: "joao", participants: [{ memberId: "joao", shareCents: 4590 }] }],
    );
    expect(balance!.paidCents).toBe(4590);
    expect(balance!.owedCents).toBe(4590);
    expect(balance!.balanceCents).toBe(0);
  });

  it("pagador que não participa da divisão fica credor do valor total", () => {
    const balances = computeBalances(
      ["joao", "pedro"],
      [
        {
          amountCents: 10000,
          payerId: "joao",
          participants: [
            { memberId: "pedro", shareCents: 5000 },
            { memberId: "maria", shareCents: 5000 },
          ],
        },
      ],
    );

    const joao = balances.find((entry) => entry.memberId === "joao")!;
    const pedro = balances.find((entry) => entry.memberId === "pedro")!;

    expect(joao.balanceCents).toBe(10000);
    expect(pedro.balanceCents).toBe(-5000);
  });

  it("múltiplas despesas mantêm a soma dos saldos em zero", () => {
    const expenses: ExpenseInput[] = [
      { amountCents: 30000, payerId: "joao", participants: participants(members, 30000) },
      { amountCents: 20000, payerId: "pedro", participants: participants(members, 20000) },
      {
        amountCents: 15050,
        payerId: "maria",
        participants: participants(["ana", "maria", "carlos"], 15050),
      },
    ];

    const balances = computeBalances(members, expenses);
    expect(sumNetBalances(balances)).toBe(0);
    expect(balances.every((entry) => Number.isInteger(entry.balanceCents))).toBe(true);
  });

  it("reproduz o exemplo da especificação (João +400, Pedro -400)", () => {
    // Despesas de 1.000,00 divididas igualmente (500,00 cada): João pagou 900, Pedro pagou 100.
    const expenses: ExpenseInput[] = [
      {
        amountCents: 90000,
        payerId: "joao",
        participants: [
          { memberId: "joao", shareCents: 45000 },
          { memberId: "pedro", shareCents: 45000 },
        ],
      },
      {
        amountCents: 10000,
        payerId: "pedro",
        participants: [
          { memberId: "joao", shareCents: 5000 },
          { memberId: "pedro", shareCents: 5000 },
        ],
      },
    ];

    const balances = computeBalances(["joao", "pedro"], expenses);
    const joao = balances.find((entry) => entry.memberId === "joao")!;
    const pedro = balances.find((entry) => entry.memberId === "pedro")!;

    expect(joao.paidCents).toBe(90000);
    expect(joao.owedCents).toBe(50000);
    expect(joao.balanceCents).toBe(40000);
    expect(pedro.paidCents).toBe(10000);
    expect(pedro.owedCents).toBe(50000);
    expect(pedro.balanceCents).toBe(-40000);
  });

  it("rejeita divisão cujas partes não somam o valor", () => {
    expect(() =>
      computeBalances(["joao", "pedro"], [
        {
          amountCents: 10000,
          payerId: "joao",
          participants: [
            { memberId: "joao", shareCents: 4000 },
            { memberId: "pedro", shareCents: 4000 },
          ],
        },
      ]),
    ).toThrow(/inconsistente/);
  });

  it("acerto confirmado reduz a dívida; pendente não reduz", () => {
    const expenses: ExpenseInput[] = [
      {
        amountCents: 10000,
        payerId: "joao",
        participants: [
          { memberId: "joao", shareCents: 5000 },
          { memberId: "pedro", shareCents: 5000 },
        ],
      },
    ];

    const pending: SettlementInput[] = [
      { payerId: "pedro", receiverId: "joao", amountCents: 5000, status: "pending" },
    ];
    const withPending = computeBalances(["joao", "pedro"], expenses, pending);
    const pedroPending = withPending.find((entry) => entry.memberId === "pedro")!;
    expect(pedroPending.netBalanceCents).toBe(-5000);
    expect(pedroPending.pendingSentCents).toBe(5000);

    const confirmed: SettlementInput[] = [{ ...pending[0]!, status: "confirmed" }];
    const withConfirmed = computeBalances(["joao", "pedro"], expenses, confirmed);
    expect(withConfirmed.find((entry) => entry.memberId === "pedro")!.netBalanceCents).toBe(0);
    expect(withConfirmed.find((entry) => entry.memberId === "joao")!.netBalanceCents).toBe(0);
  });
});

describe("suggestTransfers", () => {
  it("reproduz o exemplo da especificação", () => {
    const transfers = suggestTransfers([
      { memberId: "joao", netBalanceCents: 40000 },
      { memberId: "maria", netBalanceCents: 20000 },
      { memberId: "pedro", netBalanceCents: -35000 },
      { memberId: "ana", netBalanceCents: -25000 },
    ]);

    expect(transfers).toEqual([
      { payerId: "pedro", receiverId: "joao", amountCents: 35000 },
      { payerId: "ana", receiverId: "joao", amountCents: 5000 },
      { payerId: "ana", receiverId: "maria", amountCents: 20000 },
    ]);
  });

  it("nunca sugere mais do que o saldo disponível e zera todos", () => {
    const balances = [
      { memberId: "a", netBalanceCents: 12345 },
      { memberId: "b", netBalanceCents: 6789 },
      { memberId: "c", netBalanceCents: -10000 },
      { memberId: "d", netBalanceCents: -9134 },
    ];

    const transfers = suggestTransfers(balances);
    const netAfter = new Map(balances.map((entry) => [entry.memberId, entry.netBalanceCents]));

    for (const transfer of transfers) {
      expect(transfer.amountCents).toBeGreaterThan(0);
      netAfter.set(transfer.payerId, netAfter.get(transfer.payerId)! + transfer.amountCents);
      netAfter.set(transfer.receiverId, netAfter.get(transfer.receiverId)! - transfer.amountCents);
    }

    expect(Array.from(netAfter.values()).every((value) => value === 0)).toBe(true);
    expect(transfers.length).toBeLessThanOrEqual(balances.length - 1);
  });

  it("não sugere nada quando todos estão zerados", () => {
    expect(suggestTransfers([{ memberId: "a", netBalanceCents: 0 }])).toEqual([]);
  });

  it("integra com saldos calculados a partir de despesas", () => {
    const expenses: ExpenseInput[] = [
      { amountCents: 10000, payerId: "joao", participants: participants(["joao", "pedro", "ana"], 10000) },
      { amountCents: 9000, payerId: "ana", participants: participants(["joao", "pedro", "ana"], 9000) },
    ];
    const balances = computeBalances(["joao", "pedro", "ana"], expenses);
    const transfers = suggestTransfers(balances);

    const net = new Map(balances.map((entry) => [entry.memberId, entry.netBalanceCents]));
    for (const transfer of transfers) {
      net.set(transfer.payerId, net.get(transfer.payerId)! + transfer.amountCents);
      net.set(transfer.receiverId, net.get(transfer.receiverId)! - transfer.amountCents);
    }
    expect(Array.from(net.values()).every((value) => value === 0)).toBe(true);
  });
});
