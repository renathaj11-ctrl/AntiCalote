/**
 * Edge Function: create-family-member
 *
 * Cria (ou reaproveita) a conta de um integrante e vincula à família.
 * Permite que o cadastro seja feito pelo próprio app, sem abrir o painel
 * do Supabase:
 *
 *   * admin (dono da família) — cria representantes e membros;
 *   * representante          — cria somente membros.
 *
 * A conta usa o e-mail técnico `<celular>@celular.choranopix.app`, o mesmo
 * usado pelo login por celular. Se o celular já tiver conta, ela apenas é
 * vinculada à família (a senha informada é ignorada).
 *
 * Segurança: permissões conferidas aqui, com service_role, antes de criar o
 * usuário no Auth. Nada é confiado ao cliente.
 *
 * Deploy: supabase functions deploy create-family-member
 */

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PHONE_AUTH_DOMAIN = "celular.choranopix.app";

type Role = "member" | "representative";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Mesma normalização usada no app e nas RPCs (dígitos E.164 sem `+`). */
function normalizePhoneDigits(input: string): string | null {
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

function isStrongPassword(value: string): boolean {
  return value.length >= 8 && /[a-zA-Z]/.test(value) && /\d/.test(value);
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
    console.error("create-family-member: variáveis do Supabase ausentes");
    return json({ error: "SERVER_MISCONFIGURED" }, 500);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    console.warn("create-family-member: chamada sem token de sessão");
    return json({ error: "NOT_AUTHENTICATED" }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  const callerId = userData.user?.id;

  if (userError || !callerId) {
    console.warn("create-family-member: token sem usuário válido", {
      reason: userError?.message ?? "sem usuário na sessão",
    });
    return json({ error: "NOT_AUTHENTICATED" }, 401);
  }

  let payload: {
    familyId?: unknown;
    name?: unknown;
    phone?: unknown;
    password?: unknown;
    role?: unknown;
  };
  try {
    payload = await request.json();
  } catch {
    return json({ error: "INVALID_BODY" }, 400);
  }

  const familyId = typeof payload.familyId === "string" ? payload.familyId.trim() : "";
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const requestedRole = payload.role === "representative" ? "representative" : "member";

  if (!familyId) return json({ error: "INVALID_FAMILY" }, 400);
  if (name.length < 2 || name.length > 80) return json({ error: "INVALID_NAME" }, 400);

  const digits = normalizePhoneDigits(phone);
  if (!digits) return json({ error: "INVALID_PHONE" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: family, error: familyError } = await admin
    .from("families")
    .select("id, owner_id")
    .eq("id", familyId)
    .maybeSingle();

  if (familyError) {
    console.error("create-family-member: erro ao buscar família", familyError.message);
    return json({ error: "SERVER_ERROR" }, 500);
  }
  if (!family) return json({ error: "INVALID_FAMILY" }, 404);

  const { data: membership } = await admin
    .from("family_members")
    .select("role, status")
    .eq("family_id", familyId)
    .eq("user_id", callerId)
    .maybeSingle();

  const isActive = membership?.status === "active";
  const isOwner = family.owner_id === callerId;
  const isAdmin = isOwner || (isActive && membership?.role === "admin");
  const isRepresentative = isActive && membership?.role === "representative";

  if (!isAdmin && !isRepresentative) {
    console.error("create-family-member: acesso negado", {
      familyId,
      callerId,
      ownerId: family.owner_id,
      membershipRole: membership?.role ?? null,
      membershipStatus: membership?.status ?? null,
    });
    return json({ error: "FORBIDDEN" }, 403);
  }

  // Somente o admin (dono) cadastra representantes.
  if (requestedRole === "representative" && !isAdmin) {
    return json({ error: "FORBIDDEN_ROLE" }, 403);
  }

  const email = `${digits}@${PHONE_AUTH_DOMAIN}`;
  const role: Role = requestedRole;

  // Usuário já existe? (celular já cadastrado em qualquer família)
  const { data: existingUserId, error: findError } = await admin.rpc("find_user_id_by_phone", {
    p_phone: digits,
  });

  if (findError) {
    console.error("create-family-member: erro ao consultar usuário", findError.message);
    return json({ error: "SERVER_ERROR" }, 500);
  }

  let userId = typeof existingUserId === "string" ? existingUserId : null;
  let created = false;

  if (!userId) {
    if (!password) return json({ error: "PASSWORD_REQUIRED" }, 400);
    if (!isStrongPassword(password)) return json({ error: "WEAK_PASSWORD" }, 400);

    const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    });

    if (createError) {
      const message = createError.message.toLowerCase();

      if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
        const { data: retryId } = await admin.rpc("find_user_id_by_phone", { p_phone: digits });
        userId = typeof retryId === "string" ? retryId : null;
        if (!userId) return json({ error: "EMAIL_EXISTS" }, 409);
      } else if (message.includes("password")) {
        return json({ error: "WEAK_PASSWORD" }, 400);
      } else {
        console.error("create-family-member: falha ao criar usuário", createError.message);
        return json({ error: "USER_CREATE_FAILED" }, 502);
      }
    } else {
      userId = createdUser.user?.id ?? null;
      created = true;
      if (!userId) return json({ error: "USER_CREATE_FAILED" }, 502);
    }
  }

  if (!created) {
    // Conta existente: mantém a mesma pessoa e atualiza apenas o nome exibido.
    const { error: profileError } = await admin
      .from("profiles")
      .upsert({ id: userId, name }, { onConflict: "id" });
    if (profileError) {
      console.error("create-family-member: erro ao atualizar perfil", profileError.message);
      return json({ error: "SERVER_ERROR" }, 500);
    }
  }

  const { data: existingMember, error: memberLookupError } = await admin
    .from("family_members")
    .select("id, status, role")
    .eq("family_id", familyId)
    .eq("user_id", userId)
    .maybeSingle();

  if (memberLookupError) {
    console.error("create-family-member: erro ao buscar vínculo", memberLookupError.message);
    return json({ error: "SERVER_ERROR" }, 500);
  }

  if (existingMember) {
    if (existingMember.status === "active") {
      return json({ error: "ALREADY_MEMBER" }, 409);
    }

    // Representante não pode reativar nem rebaixar um administrador.
    if (existingMember.role === "admin" && !isAdmin) {
      return json({ error: "FORBIDDEN" }, 403);
    }

    const { data: reactivated, error: reactivateError } = await admin
      .from("family_members")
      .update({ status: "active", role, joined_at: new Date().toISOString() })
      .eq("id", existingMember.id)
      .select("id")
      .single();

    if (reactivateError || !reactivated) {
      console.error("create-family-member: erro ao reativar vínculo", reactivateError?.message);
      return json({ error: "MEMBER_CREATE_FAILED" }, 500);
    }

    return json({ ok: true, userId, memberId: reactivated.id, created: false, role, email });
  }

  const { data: member, error: insertError } = await admin
    .from("family_members")
    .insert({ family_id: familyId, user_id: userId, role, status: "active" })
    .select("id")
    .single();

  if (insertError || !member) {
    console.error("create-family-member: erro ao vincular membro", insertError?.message);
    return json({ error: "MEMBER_CREATE_FAILED" }, 500);
  }

  return json({ ok: true, userId, memberId: member.id, created, role, email });
});
