/**
 * Smoke test de integração contra um projeto Supabase REAL.
 *
 * Verifica o que só o ambiente hospedado revela: GRANTs, RLS com JWT real,
 * RPCs transacionais, convite ponta a ponta e regras administrativas.
 *
 * Cria dois usuários e uma família temporários e APAGA tudo ao final.
 * Use apenas em projeto de desenvolvimento.
 *
 * Requer no ambiente:
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 *
 * Uso:
 *   node scripts/smoke-test.mjs
 */
const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  console.error(
    "Defina SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY no ambiente.\n" +
      "A service_role NUNCA deve ser gravada em arquivo versionado.",
  );
  process.exit(1);
}

let checks = 0;
const failures = [];

function check(condition, message, detail) {
  checks += 1;
  if (condition) {
    console.log(`  ok  ${message}`);
  } else {
    console.error(`  FALHOU  ${message}${detail ? ` → ${detail}` : ""}`);
    failures.push(message);
  }
}

async function request(path, { method = "GET", token = anonKey, body, headers = {} } = {}) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return { status: response.status, ok: response.ok, data };
}

async function signIn(email, password) {
  const response = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  return { token: response.data?.access_token ?? null, response };
}

const stamp = Date.now();
const ownerEmail = `smoke.owner.${stamp}@choranopix.test`;
const guestEmail = `smoke.guest.${stamp}@choranopix.test`;
const password = `Smoke${stamp}!a`;

let ownerId = null;
let guestId = null;
let familyId = null;
let seasonId = null;
let groupId = null;

try {
  console.log("1) Criar dois usuários de teste (Admin API)");
  const owner = await request("/auth/v1/admin/users", {
    method: "POST",
    token: serviceKey,
    body: { email: ownerEmail, password, email_confirm: true, user_metadata: { name: "Dono Smoke" } },
  });
  ownerId = owner.data?.id ?? null;
  check(owner.ok && Boolean(ownerId), "usuário dono criado e confirmado", JSON.stringify(owner.data));

  const guest = await request("/auth/v1/admin/users", {
    method: "POST",
    token: serviceKey,
    body: { email: guestEmail, password, email_confirm: true, user_metadata: { name: "Convidado Smoke" } },
  });
  guestId = guest.data?.id ?? null;
  check(guest.ok && Boolean(guestId), "usuário convidado criado e confirmado", JSON.stringify(guest.data));

  console.log("2) Login dos dois usuários");
  const ownerLogin = await signIn(ownerEmail, password);
  const ownerToken = ownerLogin.token;
  check(Boolean(ownerToken), "login do dono retorna access_token", JSON.stringify(ownerLogin.response.data));

  const guestLogin = await signIn(guestEmail, password);
  const guestToken = guestLogin.token;
  check(Boolean(guestToken), "login do convidado retorna access_token", JSON.stringify(guestLogin.response.data));

  console.log("3) Perfil e GRANTs autenticados");
  const profiles = await request("/rest/v1/profiles?select=id,name", { token: ownerToken });
  check(
    profiles.ok && Array.isArray(profiles.data) && profiles.data.length === 1,
    "GRANT + RLS: usuário enxerga apenas o próprio perfil",
    JSON.stringify(profiles.data),
  );

  const categories = await request("/rest/v1/categories?select=id,name&order=name", {
    token: ownerToken,
  });
  check(
    categories.ok && Array.isArray(categories.data) && categories.data.length >= 10,
    "categorias padrão visíveis para autenticado",
    JSON.stringify(categories.data),
  );

  console.log("4) Família e convite ponta a ponta");
  const family = await request("/rest/v1/rpc/create_family", {
    method: "POST",
    token: ownerToken,
    body: { p_name: `Família Smoke ${stamp}` },
  });
  familyId = Array.isArray(family.data) ? family.data[0]?.id : family.data?.id;
  check(family.ok && Boolean(familyId), "create_family retorna a família", JSON.stringify(family.data));

  const invitation = await request("/rest/v1/rpc/create_invitation", {
    method: "POST",
    token: ownerToken,
    body: { p_family_id: familyId, p_email: guestEmail, p_expires_days: 7 },
  });
  const inviteToken = typeof invitation.data === "string" ? invitation.data : null;
  check(invitation.ok && inviteToken?.length === 64, "create_invitation retorna token de 64 caracteres", JSON.stringify(invitation.data));

  const accepted = await request("/rest/v1/rpc/accept_invitation", {
    method: "POST",
    token: guestToken,
    body: { p_token: inviteToken },
  });
  check(accepted.ok, "convidado aceita o convite", JSON.stringify(accepted.data));

  const members = await request("/rest/v1/family_members?select=id,user_id,role,status", {
    token: ownerToken,
  });
  check(
    members.ok && Array.isArray(members.data) && members.data.length === 2,
    "família tem 2 membros ativos",
    JSON.stringify(members.data),
  );
  const ownerMemberId = members.data?.find((row) => row.user_id === ownerId)?.id;
  const guestMemberId = members.data?.find((row) => row.user_id === guestId)?.id;

  console.log("5) Temporada transacional e participantes");
  const season = await request("/rest/v1/rpc/create_season", {
    method: "POST",
    token: ownerToken,
    body: {
      p_family_id: familyId,
      p_name: "Verão Smoke",
      p_description: "Teste de integração",
      p_start_date: "2026-12-20",
      p_end_date: "2027-02-28",
      p_status: "active",
      p_family_member_ids: [ownerMemberId, guestMemberId],
    },
  });
  seasonId = season.data?.id;
  check(season.ok && Boolean(seasonId), "create_season cria a temporada", JSON.stringify(season.data));

  const participantCount = await request(
    `/rest/v1/season_members?select=id&season_id=eq.${seasonId}&status=eq.active`,
    { token: ownerToken },
  );
  check(
    participantCount.ok && participantCount.data?.length === 2,
    "temporada criada com 2 participantes",
    JSON.stringify(participantCount.data),
  );

  const guestCannotCreate = await request("/rest/v1/rpc/create_season", {
    method: "POST",
    token: guestToken,
    body: {
      p_family_id: familyId,
      p_name: "Tentativa do membro",
      p_start_date: "2027-03-01",
      p_status: "planned",
      p_family_member_ids: [guestMemberId],
    },
  });
  check(!guestCannotCreate.ok, "membro comum NÃO cria temporada", JSON.stringify(guestCannotCreate.data));

  const reduced = await request("/rest/v1/rpc/set_season_members", {
    method: "POST",
    token: ownerToken,
    body: { p_season_id: seasonId, p_family_member_ids: [ownerMemberId] },
  });
  check(reduced.ok && reduced.data === 1, "set_season_members ativa apenas o escolhido", JSON.stringify(reduced.data));

  const removedGuest = await request(
    `/rest/v1/season_members?select=status&season_id=eq.${seasonId}&family_member_id=eq.${guestMemberId}`,
    { token: ownerToken },
  );
  check(removedGuest.data?.[0]?.status === "removed", "participante retirado vira removed", JSON.stringify(removedGuest.data));

  const closed = await request("/rest/v1/rpc/update_season", {
    method: "POST",
    token: ownerToken,
    body: {
      p_season_id: seasonId,
      p_name: "Verão Smoke (encerrado)",
      p_description: "Fim",
      p_start_date: "2026-12-20",
      p_end_date: "2027-02-28",
      p_status: "closed",
    },
  });
  check(closed.ok && closed.data?.status === "closed", "update_season encerra a temporada", JSON.stringify(closed.data));

  const closedBlock = await request("/rest/v1/rpc/set_season_members", {
    method: "POST",
    token: ownerToken,
    body: { p_season_id: seasonId, p_family_member_ids: [ownerMemberId, guestMemberId] },
  });
  check(!closedBlock.ok, "temporada encerrada bloqueia troca de participantes", JSON.stringify(closedBlock.data));

  console.log("6) Grupos de divisão");
  const group = await request("/rest/v1/rpc/create_expense_group", {
    method: "POST",
    token: ownerToken,
    body: {
      p_family_id: familyId,
      p_name: "Churrasco Smoke",
      p_description: "Teste",
      p_family_member_ids: [ownerMemberId, guestMemberId],
    },
  });
  groupId = group.data?.id;
  check(group.ok && Boolean(groupId), "create_expense_group cria o grupo", JSON.stringify(group.data));

  const groupMembers = await request(
    `/rest/v1/expense_group_members?select=id&group_id=eq.${groupId}`,
    { token: ownerToken },
  );
  check(groupMembers.ok && groupMembers.data?.length === 2, "grupo com 2 integrantes", JSON.stringify(groupMembers.data));

  const groupUpdate = await request("/rest/v1/rpc/update_expense_group", {
    method: "POST",
    token: ownerToken,
    body: {
      p_group_id: groupId,
      p_name: "Churrasco Smoke",
      p_description: "Atualizado",
      p_family_member_ids: [ownerMemberId],
    },
  });
  check(groupUpdate.ok, "update_expense_group substitui integrantes", JSON.stringify(groupUpdate.data));

  const guestCannotDelete = await request(`/rest/v1/expense_groups?id=eq.${groupId}`, {
    method: "DELETE",
    token: guestToken,
  });
  const groupStillThere = await request(
    `/rest/v1/expense_groups?select=id&id=eq.${groupId}`,
    { token: ownerToken },
  );
  check(
    groupStillThere.data?.length === 1,
    "membro comum não exclui grupo",
    JSON.stringify({ delete: guestCannotDelete.status, rows: groupStillThere.data }),
  );

  console.log("7) Regras administrativas");
  const ownerDemotion = await request(`/rest/v1/family_members?id=eq.${ownerMemberId}`, {
    method: "PATCH",
    token: ownerToken,
    body: { role: "member" },
  });
  check(!ownerDemotion.ok, "dono não pode ser rebaixado", JSON.stringify(ownerDemotion.data));

  const revokeInvite = await request("/rest/v1/rpc/create_invitation", {
    method: "POST",
    token: ownerToken,
    body: { p_family_id: familyId, p_email: `revogar.${stamp}@choranopix.test`, p_expires_days: 7 },
  });
  check(revokeInvite.ok, "convite para revogação criado", JSON.stringify(revokeInvite.data));

  const revoke = await request(
    `/rest/v1/invitations?family_id=eq.${familyId}&email=eq.revogar.${stamp}%40choranopix.test`,
    { method: "PATCH", token: ownerToken, body: { status: "revoked" } },
  );
  check(revoke.ok && revoke.data?.[0]?.status === "revoked", "convite revogado", JSON.stringify(revoke.data));

  const reopen = await request(
    `/rest/v1/invitations?family_id=eq.${familyId}&email=eq.revogar.${stamp}%40choranopix.test`,
    { method: "PATCH", token: ownerToken, body: { status: "pending" } },
  );
  check(!reopen.ok, "convite revogado não volta a pendente", JSON.stringify(reopen.data));

  console.log("8) Categorias personalizadas");
  const customCategory = await request("/rest/v1/categories", {
    method: "POST",
    token: ownerToken,
    body: { family_id: familyId, name: `Padaria ${stamp}`, icon: "tag" },
  });
  check(customCategory.ok, "administrador cria categoria da família", JSON.stringify(customCategory.data));

  const guestSeesCategory = await request(
    `/rest/v1/categories?select=id,name&family_id=eq.${familyId}`,
    { token: guestToken },
  );
  check(
    guestSeesCategory.ok && guestSeesCategory.data?.length === 1,
    "membro vê a categoria da família",
    JSON.stringify(guestSeesCategory.data),
  );
} catch (error) {
  failures.push(`exceção: ${error instanceof Error ? error.message : String(error)}`);
  console.error(error);
} finally {
  console.log("9) Limpeza dos dados de teste");
  const cleanup = [
    ["expense_groups", `family_id=eq.${familyId}`],
    ["season_members", seasonId ? `season_id=eq.${seasonId}` : null],
    ["seasons", familyId ? `family_id=eq.${familyId}` : null],
    ["invitations", familyId ? `family_id=eq.${familyId}` : null],
    ["family_members", familyId ? `family_id=eq.${familyId}` : null],
    ["categories", familyId ? `family_id=eq.${familyId}` : null],
    ["audit_logs", familyId ? `family_id=eq.${familyId}` : null],
    ["families", familyId ? `id=eq.${familyId}` : null],
  ];

  for (const [table, filter] of cleanup) {
    if (!filter) continue;
    await request(`/rest/v1/${table}?${filter}`, { method: "DELETE", token: serviceKey });
  }

  if (familyId) {
    const gone = await request(`/rest/v1/families?select=id&id=eq.${familyId}`, {
      token: serviceKey,
    });
    check(gone.ok && gone.data?.length === 0, "família temporária removida", JSON.stringify(gone.data));
  }

  for (const id of [guestId, ownerId]) {
    if (!id) continue;
    const removed = await request(`/auth/v1/admin/users/${id}`, {
      method: "DELETE",
      token: serviceKey,
    });
    check(removed.ok, `usuário temporário ${id.slice(0, 8)}… removido`, JSON.stringify(removed.data));
  }
}

console.log("");
if (failures.length > 0) {
  console.error(`${failures.length} de ${checks} verificações falharam.`);
  process.exit(1);
}
console.log(`Todas as ${checks} verificações passaram no projeto Supabase real.`);
