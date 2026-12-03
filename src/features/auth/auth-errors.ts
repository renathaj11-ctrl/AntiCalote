const messages: Array<[RegExp, string]> = [
  [/invalid login credentials/i, "Celular ou senha inválidos."],
  [/email not confirmed/i, "Conta ainda não confirmada no Supabase."],
  [/password should be at least (\d+) characters/i, "A senha deve ter pelo menos $1 caracteres."],
  [/for security purposes, you can only request this after (\d+) seconds?/i, "Aguarde $1 segundos antes de tentar novamente."],
  [/auth session missing/i, "Sessão expirada. Entre novamente."],
  [/failed to fetch|networkerror/i, "Não foi possível conectar ao servidor. Verifique sua internet."],
  [/rate limit/i, "Muitas tentativas. Aguarde um instante."],
];

/** Traduz mensagens do Supabase Auth para português, preservando o original como fallback. */
export function authErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message)
          : "";

  for (const [pattern, message] of messages) {
    if (pattern.test(raw)) return raw.replace(pattern, message);
  }

  return raw || "Ocorreu um erro inesperado. Tente novamente.";
}
