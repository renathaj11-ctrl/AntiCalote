export const PHONE_AUTH_DOMAIN = "celular.choranopix.app";

/**
 * Normaliza um número de celular para dígitos no padrão E.164 sem o `+` (ex.: `5511999999999`).
 * Aceita números brasileiros com ou sem DDD/código do país (`55`) e números internacionais com `+`.
 */
export function normalizePhoneDigits(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const rawDigits = trimmed.replace(/\D/g, "");
  if (!rawDigits) return null;

  if (trimmed.startsWith("+")) {
    if (rawDigits.length < 10 || rawDigits.length > 15) return null;
    if (rawDigits.startsWith("55")) {
      if ((rawDigits.length !== 12 && rawDigits.length !== 13) || rawDigits[2] === "0") {
        return null;
      }
    }
    return rawDigits;
  }

  let digits = rawDigits;
  if ((digits.length === 11 || digits.length === 12) && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  if (digits.length === 10 || digits.length === 11) {
    if (digits[0] === "0") return null;
    return `55${digits}`;
  }

  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    if (digits[2] === "0") return null;
    return digits;
  }

  return null;
}

/** Converte o celular normalizado para o e-mail técnico usado no Supabase Auth (sem SMS). */
export function phoneToAuthEmail(input: string): string | null {
  const digits = normalizePhoneDigits(input);
  return digits ? `${digits}@${PHONE_AUTH_DOMAIN}` : null;
}

function extractPhoneDigits(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const suffix = `@${PHONE_AUTH_DOMAIN}`;
  const raw = lower.endsWith(suffix) ? trimmed.slice(0, -suffix.length) : trimmed;
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 10 ? digits : null;
}

/** Formata um celular (ou e-mail técnico) para exibição legível no Brasil. */
export function formatPhoneDisplay(input: string | null | undefined): string {
  if (!input) return "";
  const digits = extractPhoneDigits(input);
  if (!digits) return input;

  if (digits.startsWith("55") && digits.length === 13) {
    return `(${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }

  if (digits.startsWith("55") && digits.length === 12) {
    return `(${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }

  return `+${digits}`;
}

/** Identificador legível do usuário autenticado (prioriza celular formatado). */
export function userContactLabel(
  user: { phone?: string | null; email?: string | null } | null | undefined,
): string {
  if (!user) return "";
  if (user.phone) return formatPhoneDisplay(user.phone);
  if (user.email) {
    if (user.email.toLowerCase().endsWith(`@${PHONE_AUTH_DOMAIN}`)) {
      return formatPhoneDisplay(user.email);
    }
    return user.email;
  }
  return "";
}

/** Detecta nomes provisórios gerados antes do preenchimento do nome real (ex.: só dígitos). */
export function isPlaceholderProfileName(name: string | null | undefined): boolean {
  const trimmed = name?.trim() ?? "";
  if (trimmed.length < 2) return true;
  if (/^\d{8,}$/.test(trimmed)) return true;
  return trimmed === "Membro" || trimmed === "Sem nome";
}
