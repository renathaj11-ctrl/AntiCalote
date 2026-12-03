/**
 * Edge Function: invite-signup
 *
 * Cria a conta de um convidado SOMENTE se o token do convite for válido.
 * É o que permite manter o cadastro público desabilitado no Supabase Auth.
 *
 * Segurança:
 *   * usa a service_role key, que existe apenas no ambiente da função;
 *   * valida o hash do token, status e expiração antes de criar o usuário;
 *   * não cria vínculo com a família (isso é feito por accept_invitation,
 *     que exige que o e-mail da sessão seja o e-mail convidado);
 *   * o cliente envia apenas token, nome e senha.
 *
 * Deploy:
 *   supabase functions deploy invite-signup
 *
 * Variáveis injetadas automaticamente pelo Supabase:
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  let payload: { token?: unknown; name?: unknown; password?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ error: "INVALID_BODY" }, 400);
  }

  const token = typeof payload.token === "string" ? payload.token.trim() : "";
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  if (token.length < 16) return json({ error: "INVITE_INVALID" }, 404);
  if (name.length < 2 || name.length > 80) return json({ error: "INVALID_NAME" }, 400);
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return json({ error: "WEAK_PASSWORD" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    console.error("invite-signup: variáveis do Supabase ausentes");
    return json({ error: "SERVER_MISCONFIGURED" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const tokenHash = await sha256Hex(token);

  const { data: invitation, error: invitationError } = await admin
    .from("invitations")
    .select("id, email, status, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (invitationError) {
    console.error("invite-signup: erro ao buscar convite", invitationError.message);
    return json({ error: "SERVER_ERROR" }, 500);
  }

  if (!invitation) return json({ error: "INVITE_INVALID" }, 404);

  if (invitation.status !== "pending") {
    return json({ error: "INVITE_ALREADY_USED" }, 409);
  }

  if (new Date(invitation.expires_at).getTime() < Date.now()) {
    await admin.from("invitations").update({ status: "expired" }).eq("id", invitation.id);
    return json({ error: "INVITE_EXPIRED" }, 410);
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: invitation.email,
    password,
    email_confirm: true,
    user_metadata: { name },
  });

  if (createError) {
    const message = createError.message.toLowerCase();

    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return json({ error: "EMAIL_EXISTS" }, 409);
    }

    if (message.includes("password")) {
      return json({ error: "WEAK_PASSWORD" }, 400);
    }

    console.error("invite-signup: falha ao criar usuário", createError.message);
    return json({ error: "SERVER_ERROR" }, 500);
  }

  return json({ ok: true, email: invitation.email, user_id: created.user?.id ?? null });
});
