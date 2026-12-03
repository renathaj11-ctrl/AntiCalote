/**
 * Configuração de ambiente.
 *
 * Somente variáveis com prefixo VITE_ são expostas ao bundle do frontend.
 * A chave usada aqui é a `anon key`, que é pública por definição.
 * NUNCA coloque `service_role` em variáveis VITE_*.
 */

function readString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const url = readString(import.meta.env.VITE_SUPABASE_URL);
const anonKey = readString(import.meta.env.VITE_SUPABASE_ANON_KEY);
const inviteSignupFunction = readString(import.meta.env.VITE_INVITE_SIGNUP_FUNCTION);
const inviteEmailFunction = readString(import.meta.env.VITE_INVITE_EMAIL_FUNCTION);
const createMemberFunction =
  readString(import.meta.env.VITE_CREATE_MEMBER_FUNCTION) ?? "create-family-member";

const missing: string[] = [];
if (!url) missing.push("VITE_SUPABASE_URL");
if (!anonKey) missing.push("VITE_SUPABASE_ANON_KEY");

export const env = {
  supabaseUrl: url,
  supabaseAnonKey: anonKey,
  inviteSignupFunction,
  inviteEmailFunction,
  createMemberFunction,
  isConfigured: missing.length === 0,
  missing,
} as const;

export const envError = env.isConfigured
  ? null
  : `Configure ${missing.join(" e ")} no arquivo .env.local para conectar ao Supabase.`;

/** URL pública do app, usada em links de convite e recuperação de senha. */
export const appUrl = readString(import.meta.env.VITE_APP_URL) ?? window.location.origin;
