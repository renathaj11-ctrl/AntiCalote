import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  try {
    return format(parseISO(isoDate), "dd/MM/yyyy", { locale: ptBR });
  } catch {
    return "—";
  }
}

/**
 * Formata um timestamp (timestamptz) como data no fuso America/Sao_Paulo.
 * Não use `slice(0, 10)` em timestamps: isso exibe a data UTC, que pode ser
 * um dia à frente à noite no Brasil.
 */
export function formatTimestampDate(timestamp: string | null | undefined): string {
  if (!timestamp) return "—";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function formatDateShort(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  try {
    return format(parseISO(isoDate), "dd MMM", { locale: ptBR });
  } catch {
    return "—";
  }
}

export function formatDateRange(start: string, end: string | null): string {
  if (!end) return `Desde ${formatDate(start)}`;
  return `${formatDate(start)} — ${formatDate(end)}`;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"•".repeat(Math.max(1, local.length - visible.length))}@${domain}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : "";
  return `${first}${last}`.toUpperCase();
}

export const seasonStatusLabel: Record<string, string> = {
  planned: "Planejada",
  active: "Em andamento",
  closed: "Encerrada",
};

export const seasonStatusTone: Record<string, "neutral" | "green" | "amber" | "blue"> = {
  planned: "blue",
  active: "green",
  closed: "neutral",
};

export const settlementStatusLabel: Record<string, string> = {
  pending: "Pendente",
  confirmed: "Confirmado",
  contested: "Contestado",
  cancelled: "Cancelado",
};

export const settlementStatusTone: Record<
  string,
  "neutral" | "green" | "amber" | "blue" | "red"
> = {
  pending: "amber",
  confirmed: "green",
  contested: "red",
  cancelled: "neutral",
};

export const expenseStatusLabel: Record<string, string> = {
  active: "Ativa",
  cancelled: "Cancelada",
};

/** Data de hoje no fuso America/Sao_Paulo, no formato YYYY-MM-DD (para inputs date). */
export function todayInSaoPaulo(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}
