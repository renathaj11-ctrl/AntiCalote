/**
 * Utilitários monetários.
 *
 * REGRA: dinheiro nunca é representado por ponto flutuante.
 * Todos os valores circulam como inteiros em centavos (BIGINT no banco).
 */

const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formata centavos como moeda brasileira: 123456 -> "R$ 1.234,56". */
export function formatBRL(cents: number): string {
  if (!Number.isFinite(cents)) return "R$ 0,00";
  return brlFormatter.format(cents / 100);
}

/** Formata centavos sem símbolo: 123456 -> "1.234,56". */
export function formatCents(cents: number): string {
  return formatBRL(cents).replace(/^R\$\s?/, "");
}

/**
 * Converte texto digitado pelo usuário em centavos.
 *
 * Aceita: "1234,56", "1.234,56", "R$ 1.234,56", "1234.56", "1.234".
 * Rejeita: vazio, zero, negativo, mais de 2 casas decimais explícitas e texto inválido.
 * Retorna `null` quando o valor não é um preço válido.
 */
export function parseBRLToCents(input: string): number | null {
  if (input.includes("-")) return null;

  const cleaned = input.replace(/[^\d.,]/g, "").trim();
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  let normalized: string;

  if (lastComma >= 0 && lastDot >= 0) {
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const decimals = cleaned.length - lastComma - 1;
    if (decimals < 1 || decimals > 2) return null;
    normalized = cleaned.replace(",", ".");
  } else if (lastDot >= 0) {
    const decimals = cleaned.length - lastDot - 1;
    if (decimals === 0) return null;
    if (decimals <= 2) normalized = cleaned;
    else if (decimals === 3) normalized = cleaned.replace(/\./g, "");
    else return null;
  } else {
    normalized = cleaned;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;

  const [integerPart, decimalPart = ""] = normalized.split(".");
  const cents =
    Number.parseInt(integerPart, 10) * 100 +
    Number.parseInt(decimalPart.padEnd(2, "0") || "0", 10);

  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

/**
 * Divide um valor em centavos igualmente entre `count` pessoas.
 *
 * O resto da divisão é distribuído 1 centavo por vez, do primeiro para o último,
 * garantindo `soma(partes) === total` e diferença máxima de 1 centavo.
 *
 * @throws quando `count < 1` ou o valor é menor que 1 centavo por pessoa.
 */
export function splitAmountCents(totalCents: number, count: number): number[] {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error("O valor da despesa deve ser maior que zero.");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("Informe pelo menos um participante na divisão.");
  }
  if (totalCents < count) {
    throw new Error("O valor é menor que 1 centavo por participante.");
  }

  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;

  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

export function sumCents(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
