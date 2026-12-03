/**
 * Edge Function: send-invitation
 *
 * Envia por e-mail o link de um convite JÁ criado por `create_invitation`.
 * O cliente envia apenas o id do convite e o token em claro; o servidor
 * confere o hash, a validade e se quem chamou é administrador da família.
 *
 * Provedor: Resend (https://resend.com). Variáveis necessárias:
 *   RESEND_API_KEY          — chave da API do Resend
 *   INVITATION_FROM_EMAIL   — remetente verificado, ex.: "AntiCalote <convite@seudominio.com>"
 *   APP_URL                 — URL pública do app, ex.: https://choranopix.vercel.app
 *
 * Sem essas variáveis a função responde EMAIL_NOT_CONFIGURED e o app orienta
 * copiar o link manualmente. Nada é simulado.
 *
 * Deploy: supabase functions deploy send-invitation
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

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceKey) {
    console.error("send-invitation: variáveis do Supabase ausentes");
    return json({ error: "SERVER_MISCONFIGURED" }, 500);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return json({ error: "FORBIDDEN" }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  const userId = userData.user?.id;

  if (userError || !userId) {
    return json({ error: "FORBIDDEN" }, 401);
  }

  let payload: { invitationId?: unknown; token?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ error: "INVALID_BODY" }, 400);
  }

  const invitationId = typeof payload.invitationId === "string" ? payload.invitationId : "";
  const token = typeof payload.token === "string" ? payload.token.trim() : "";

  if (!invitationId || token.length < 16) {
    return json({ error: "INVITE_INVALID" }, 404);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const tokenHash = await sha256Hex(token);

  const { data: invitation, error: invitationError } = await admin
    .from("invitations")
    .select("id, family_id, email, status, expires_at")
    .eq("id", invitationId)
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (invitationError) {
    console.error("send-invitation: erro ao buscar convite", invitationError.message);
    return json({ error: "SERVER_ERROR" }, 500);
  }

  if (!invitation) return json({ error: "INVITE_INVALID" }, 404);
  if (invitation.status !== "pending") return json({ error: "INVITE_ALREADY_USED" }, 409);

  if (new Date(invitation.expires_at).getTime() < Date.now()) {
    await admin.from("invitations").update({ status: "expired" }).eq("id", invitation.id);
    return json({ error: "INVITE_EXPIRED" }, 410);
  }

  const { data: membership } = await admin
    .from("family_members")
    .select("role, status")
    .eq("family_id", invitation.family_id)
    .eq("user_id", userId)
    .maybeSingle();

  const { data: family } = await admin
    .from("families")
    .select("name, owner_id")
    .eq("id", invitation.family_id)
    .maybeSingle();

  const isAdmin =
    family?.owner_id === userId ||
    (membership?.status === "active" && membership?.role === "admin");

  if (!isAdmin) return json({ error: "FORBIDDEN" }, 403);

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const fromEmail = Deno.env.get("INVITATION_FROM_EMAIL");
  const appUrl = Deno.env.get("APP_URL")?.replace(/\/+$/, "");

  if (!resendKey || !fromEmail || !appUrl) {
    return json({ error: "EMAIL_NOT_CONFIGURED" }, 503);
  }

  const inviteUrl = `${appUrl}/invite/${encodeURIComponent(token)}`;
  const familyName = family?.name ?? "sua família";
  const expires = new Date(invitation.expires_at).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });

  const html = `
    <div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0b1220">
      <h1 style="font-size:20px;margin:0 0 8px">Você foi convidado para ${escapeHtml(familyName)}</h1>
      <p style="font-size:15px;line-height:1.6;color:#3f4a5c">
        Use o botão abaixo para criar sua conta no <strong>AntiCalote</strong> e participar das
        despesas da família. O convite vale até <strong>${escapeHtml(expires)}</strong> e só pode ser
        usado uma vez.
      </p>
      <p style="margin:24px 0">
        <a href="${inviteUrl}" style="display:inline-block;background:#dd6f05;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px">
          Aceitar convite
        </a>
      </p>
      <p style="font-size:12px;line-height:1.6;color:#6b7688">
        Se o botão não funcionar, copie este link:<br />
        <span style="word-break:break-all">${escapeHtml(inviteUrl)}</span>
      </p>
      <p style="font-size:12px;color:#6b7688">Se você não esperava este convite, ignore esta mensagem.</p>
    </div>
  `;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [invitation.email],
      subject: `Convite para ${familyName} — AntiCalote`,
      html,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("send-invitation: Resend recusou", response.status, detail.slice(0, 300));
    return json({ error: "EMAIL_SEND_FAILED" }, 502);
  }

  return json({ ok: true, email: invitation.email });
});
