/**
 * Validação real das migrations SQL.
 *
 * Sobe um PostgreSQL em WASM (PGlite), cria os stubs do Supabase
 * (auth.users, auth.uid(), storage.*, roles anon/authenticated),
 * aplica TODAS as migrations em ordem e executa testes funcionais:
 *
 *  1. trigger de perfil no cadastro;
 *  2. create_family + vínculo de admin;
 *  3. soma das partes = valor da despesa (inclusive falha atômica);
 *  4. soma dos saldos = zero;
 *  5. acerto confirmado reduz o saldo; pendente não reduz;
 *  6. sugestões de transferência zeram todos os saldos;
 *  7. convite: preview, aceite e vínculo;
 *  8. RLS: usuário de fora não lê a família.
 *
 * Uso: npm run db:validate
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const migrationsDir = path.resolve("supabase/migrations");
const db = new PGlite();

let checks = 0;

function assert(condition, message) {
  checks += 1;
  if (!condition) throw new Error(`FALHOU: ${message}`);
  console.log(`  ok  ${message}`);
}

async function exec(sql) {
  await db.exec(sql);
}

async function query(sql) {
  const result = await db.query(sql);
  return result.rows;
}

async function asUser(userId) {
  await query(`select set_config('request.jwt.claim.sub', '${userId ?? ""}', false)`);
}

const USERS = {
  joao: "11111111-1111-4111-8111-111111111111",
  pedro: "22222222-2222-4222-8222-222222222222",
  maria: "33333333-3333-4333-8333-333333333333",
  ana: "44444444-4444-4444-8444-444444444444",
  carla: "55555555-5555-4555-8555-555555555555",
  outsider: "99999999-9999-4999-8999-999999999999",
};

async function applyStubs(targetDb) {
  await targetDb.exec(`
    create schema if not exists auth;
    create schema if not exists storage;

    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;

    create table auth.users (
      id uuid primary key default gen_random_uuid(),
      email text unique,
      phone text unique,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );

    create or replace function auth.uid()
    returns uuid
    language sql
    stable
    as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    create table storage.buckets (
      id text primary key,
      name text not null,
      public boolean not null default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );

    create table storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text not null,
      name text not null,
      owner uuid,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table storage.objects enable row level security;

    create or replace function storage.foldername(p_name text)
    returns text[]
    language sql
    immutable
    as $$
      select (string_to_array(p_name, '/'))[1:greatest(array_length(string_to_array(p_name, '/'), 1) - 1, 0)];
    $$;
  `);
}

async function main() {
  console.log("1) Stubs do ambiente Supabase");
  await applyStubs(db);

  console.log("2) Aplicando migrations");
  const files = (await readdir(migrationsDir)).filter((file) => file.endsWith(".sql")).sort();
  assert(files.length >= 9, `${files.length} migrations encontradas`);

  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    try {
      await db.exec(sql);
      console.log(`  ok  ${file}`);
    } catch (error) {
      console.error(`  ERRO em ${file}`);
      throw error;
    }
  }

  // Privilégios de tabela vêm da migration 0010 (grant para authenticated e
  // service_role), exatamente como no Supabase. Aqui só falta o schema storage,
  // que é gerenciado pela plataforma.
  await exec(`
    grant select, insert, update, delete on storage.objects to authenticated;
  `);

  console.log("3) Cadastro cria perfil automaticamente");
  await exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${USERS.joao}', 'joao@teste.com', '{"name":"João"}'::jsonb),
      ('${USERS.pedro}', 'pedro@teste.com', '{"name":"Pedro"}'::jsonb),
      ('${USERS.maria}', 'maria@teste.com', '{"name":"Maria"}'::jsonb),
      ('${USERS.ana}', 'ana@teste.com', '{"name":"Ana"}'::jsonb),
      ('${USERS.carla}', 'carla@teste.com', '{"name":"Carla"}'::jsonb),
      ('${USERS.outsider}', 'fora@teste.com', '{"name":"Fora"}'::jsonb);
  `);
  const profiles = await query(`select id, name from public.profiles order by name`);
  assert(profiles.length === 6, "6 perfis criados pelo trigger on_auth_user_created");

  console.log("4) create_family");
  await asUser(USERS.joao);
  const created = await query(`select * from public.create_family('Família Teste')`);
  const familyId = created[0].id;
  assert(Boolean(familyId), "família criada");
  assert(created[0].owner_id === USERS.joao, "criador é o owner");

  const membership = await query(
    `select role, status from public.family_members where family_id = '${familyId}' and user_id = '${USERS.joao}'`,
  );
  assert(membership[0].role === "admin" && membership[0].status === "active", "criador vira admin ativo");

  await exec(`
    insert into public.family_members (family_id, user_id, role, status) values
      ('${familyId}', '${USERS.pedro}', 'member', 'active'),
      ('${familyId}', '${USERS.maria}', 'member', 'active'),
      ('${familyId}', '${USERS.ana}', 'member', 'active');
  `);

  console.log("5) Temporada e participantes");
  const seasonRows = await query(`
    insert into public.seasons (family_id, name, start_date, end_date, status)
    values ('${familyId}', 'Verão 2026/2027', '2026-12-20', '2027-02-28', 'active')
    returning id;
  `);
  const seasonId = seasonRows[0].id;

  await exec(`
    insert into public.season_members (season_id, family_member_id)
    select '${seasonId}', id from public.family_members where family_id = '${familyId}';
  `);

  const memberRows = await query(
    `select id, user_id from public.family_members where family_id = '${familyId}'`,
  );
  const memberByUser = Object.fromEntries(memberRows.map((row) => [row.user_id, row.id]));

  console.log("6) Despesa de R$ 300 dividida em 3 (pagador participa)");
  await db.transaction(async (tx) => {
    const expense = await tx.query(`
      insert into public.expenses (season_id, description, amount_cents, payer_id, created_by, purchased_at)
      values ('${seasonId}', 'Mercado', 30000, '${memberByUser[USERS.joao]}', '${USERS.joao}', '2026-12-27')
      returning id;
    `);
    const expenseId = expense.rows[0].id;
    await tx.exec(`
      insert into public.expense_members (expense_id, family_member_id, share_cents) values
        ('${expenseId}', '${memberByUser[USERS.joao]}', 10000),
        ('${expenseId}', '${memberByUser[USERS.pedro]}', 10000),
        ('${expenseId}', '${memberByUser[USERS.maria]}', 10000);
    `);
  });
  assert(true, "despesa gravada com partes somando o total");

  console.log("7) Divisão inconsistente é rejeitada (atômica)");
  let failed = false;
  try {
    await db.transaction(async (tx) => {
      const expense = await tx.query(`
        insert into public.expenses (season_id, description, amount_cents, payer_id, created_by)
        values ('${seasonId}', 'Inconsistente', 10000, '${memberByUser[USERS.joao]}', '${USERS.joao}')
        returning id;
      `);
      await tx.exec(`
        insert into public.expense_members (expense_id, family_member_id, share_cents) values
          ('${expense.rows[0].id}', '${memberByUser[USERS.joao]}', 4000),
          ('${expense.rows[0].id}', '${memberByUser[USERS.pedro]}', 4000);
      `);
    });
  } catch {
    failed = true;
  }
  assert(failed, "soma das partes diferente do valor aborta a transação");
  const inconsistent = await query(
    `select count(*)::int as total from public.expenses where description = 'Inconsistente'`,
  );
  assert(inconsistent[0].total === 0, "nada foi gravado parcialmente");

  console.log("8) Saldos (João +200, Pedro -100, Maria -100)");
  let balances = await query(`select * from public.season_balances('${seasonId}')`);
  const balanceByUser = Object.fromEntries(
    balances.map((row) => [row.family_member_id, Number(row.net_balance_cents)]),
  );
  assert(balanceByUser[memberByUser[USERS.joao]] === 20000, "João tem +R$ 200,00");
  assert(balanceByUser[memberByUser[USERS.pedro]] === -10000, "Pedro deve R$ 100,00");
  assert(balanceByUser[memberByUser[USERS.maria]] === -10000, "Maria deve R$ 100,00");
  assert(balances.reduce((sum, row) => sum + Number(row.net_balance_cents), 0) === 0, "soma dos saldos = 0");

  console.log("9) Sugestões de transferência");
  let suggestions = await query(`select * from public.settlement_suggestions('${seasonId}')`);
  assert(suggestions.length === 2, "2 transferências sugeridas");
  assert(
    suggestions.every((row) => Number(row.amount_cents) === 10000),
    "cada devedor paga R$ 100,00",
  );
  const receivers = new Set(suggestions.map((row) => row.receiver_id));
  assert(receivers.size === 1 && receivers.has(memberByUser[USERS.joao]), "todas vão para João");

  console.log("10) Acerto pendente não quita; confirmado quita");
  const pending = await query(`
    insert into public.settlements (season_id, payer_id, receiver_id, amount_cents, status, created_by)
    values ('${seasonId}', '${memberByUser[USERS.pedro]}', '${memberByUser[USERS.joao]}', 10000, 'pending', '${USERS.pedro}')
    returning id;
  `);
  balances = await query(`select * from public.season_balances('${seasonId}')`);
  const pedroPending = balances.find((row) => row.family_member_id === memberByUser[USERS.pedro]);
  assert(Number(pedroPending.net_balance_cents) === -10000, "pendente mantém a dívida");
  assert(Number(pedroPending.pending_sent_cents) === 10000, "pendente aparece separado");

  await exec(`
    update public.settlements
    set status = 'confirmed', confirmed_by = '${USERS.joao}', confirmed_at = now()
    where id = '${pending[0].id}';
  `);
  balances = await query(`select * from public.season_balances('${seasonId}')`);
  const pedroConfirmed = balances.find((row) => row.family_member_id === memberByUser[USERS.pedro]);
  assert(Number(pedroConfirmed.net_balance_cents) === 0, "confirmado zera o saldo de Pedro");

  console.log("11) Convite: criação, preview e aceite");
  const tokenRows = await query(
    `select public.create_invitation('${familyId}', 'carla@teste.com', 7) as token`,
  );
  const token = tokenRows[0].token;
  assert(typeof token === "string" && token.length === 64, "token de 64 caracteres");

  await asUser(null);
  const preview = await query(`select * from public.invitation_preview('${token}')`);
  assert(preview[0].family_name === "Família Teste", "preview mostra a família");
  assert(preview[0].status === "pending", "convite pendente");
  assert(preview[0].already_member === false, "Carla ainda não é membro");

  await asUser(USERS.carla);
  const accepted = await query(`select public.accept_invitation('${token}') as family_id`);
  assert(accepted[0].family_id === familyId, "aceite retorna a família");

  const carlaMembership = await query(
    `select role, status from public.family_members where family_id = '${familyId}' and user_id = '${USERS.carla}'`,
  );
  assert(carlaMembership[0].status === "active", "Carla virou membro ativo");

  let reused = false;
  try {
    await query(`select public.accept_invitation('${token}')`);
  } catch {
    reused = true;
  }
  assert(reused, "convite não pode ser reutilizado");

  console.log("12) RLS: estranho não lê a família");
  await asUser(USERS.outsider);
  await exec(`set role authenticated`);
  const outsiderFamilies = await query(`select count(*)::int as total from public.families`);
  const outsiderMembers = await query(`select count(*)::int as total from public.family_members`);
  await exec(`reset role`);
  assert(outsiderFamilies[0].total === 0, "outsider não vê nenhuma família");
  assert(outsiderMembers[0].total === 0, "outsider não vê membros");

  await asUser(USERS.joao);
  await exec(`set role authenticated`);
  const memberFamilies = await query(`select count(*)::int as total from public.families`);
  const memberSeasons = await query(`select count(*)::int as total from public.seasons`);
  await exec(`reset role`);
  assert(memberFamilies[0].total === 1, "membro vê a própria família");
  assert(memberSeasons[0].total === 1, "membro vê a própria temporada");

  console.log("13) Integridade administrativa (Etapa 2)");
  await asUser(USERS.outsider);
  const outsiderFamily = await query(`select * from public.create_family('Família de Fora')`);
  const outsiderMemberRows = await query(
    `select id from public.family_members where family_id = '${outsiderFamily[0].id}' and user_id = '${USERS.outsider}'`,
  );
  const outsiderMemberId = outsiderMemberRows[0].id;

  await asUser(USERS.joao);
  await exec(`set role authenticated`);

  let crossTenantMember = false;
  try {
    await exec(`
      insert into public.season_members (season_id, family_member_id)
      values ('${seasonId}', '${outsiderMemberId}');
    `);
  } catch {
    crossTenantMember = true;
  }
  assert(crossTenantMember, "participante de outra família é rejeitado");

  const groupRows = await query(`
    insert into public.expense_groups (family_id, name, description)
    values ('${familyId}', 'Cerveja', 'Só a roda do churrasco')
    returning id;
  `);
  const groupId = groupRows[0].id;
  assert(Boolean(groupId), "administrador cria grupo de divisão");

  await exec(`
    insert into public.expense_group_members (group_id, family_member_id)
    values ('${groupId}', '${memberByUser[USERS.joao]}');
  `);

  let crossTenantGroupMember = false;
  try {
    await exec(`
      insert into public.expense_group_members (group_id, family_member_id)
      values ('${groupId}', '${outsiderMemberId}');
    `);
  } catch {
    crossTenantGroupMember = true;
  }
  assert(crossTenantGroupMember, "integrante de grupo de outra família é rejeitado");

  let ownerDemotion = false;
  try {
    await exec(`
      update public.family_members set role = 'member'
      where family_id = '${familyId}' and user_id = '${USERS.joao}';
    `);
  } catch {
    ownerDemotion = true;
  }
  assert(ownerDemotion, "dono da família não pode ser rebaixado");

  await exec(`delete from public.expense_groups where id = '${groupId}'`);
  const remainingGroups = await query(
    `select count(*)::int as total from public.expense_groups where id = '${groupId}'`,
  );
  assert(remainingGroups[0].total === 0, "administrador exclui grupo (não é histórico)");

  const inviteRows = await query(
    `select public.create_invitation('${familyId}', 'revogar@teste.com', 7) as token`,
  );
  await exec(`
    update public.invitations set status = 'revoked'
    where family_id = '${familyId}' and email = 'revogar@teste.com';
  `);
  let reopenInvite = false;
  try {
    await exec(`
      update public.invitations set status = 'pending'
      where family_id = '${familyId}' and email = 'revogar@teste.com';
    `);
  } catch {
    reopenInvite = true;
  }
  assert(reopenInvite, "convite revogado não volta a pendente");
  assert(typeof inviteRows[0].token === "string", "convite de teste criado para revogação");

  let changeInviteEmail = false;
  try {
    await exec(`
      update public.invitations set email = 'outro@teste.com'
      where family_id = '${familyId}' and email = 'revogar@teste.com';
    `);
  } catch {
    changeInviteEmail = true;
  }
  assert(changeInviteEmail, "e-mail do convite é imutável");

  await exec(`reset role`);

  console.log("14) Temporada encerrada não aceita nova despesa nem participante");
  await exec(`update public.seasons set status = 'closed' where id = '${seasonId}'`);
  await asUser(USERS.joao);
  await exec(`set role authenticated`);
  let blocked = false;
  try {
    await exec(`
      insert into public.expenses (season_id, description, amount_cents, payer_id, created_by)
      values ('${seasonId}', 'Depois do fechamento', 5000, '${memberByUser[USERS.joao]}', '${USERS.joao}');
    `);
  } catch {
    blocked = true;
  }
  assert(blocked, "RLS bloqueia despesa em temporada encerrada");

  const carlaMemberRows = await query(
    `select id from public.family_members where family_id = '${familyId}' and user_id = '${USERS.carla}'`,
  );
  let closedSeasonMember = false;
  try {
    await exec(`
      insert into public.season_members (season_id, family_member_id)
      values ('${seasonId}', '${carlaMemberRows[0].id}');
    `);
  } catch {
    closedSeasonMember = true;
  }
  assert(closedSeasonMember, "temporada encerrada não aceita novo participante");

  await exec(`update public.seasons set status = 'active' where id = '${seasonId}'`);
  await exec(`
    insert into public.season_members (season_id, family_member_id)
    values ('${seasonId}', '${carlaMemberRows[0].id}');
  `);
  assert(true, "reabrir a temporada permite incluir participante");
  await exec(`update public.seasons set status = 'closed' where id = '${seasonId}'`);
  await exec(`reset role`);

  console.log("15) RPCs transacionais da Etapa 2");
  await asUser(USERS.joao);
  await exec(`set role authenticated`);

  const carlaId = carlaMemberRows[0].id;
  const carnavalRows = await query(`
    select * from public.create_season(
      '${familyId}',
      'Carnaval 2027',
      'Teste de RPC',
      '2027-02-05',
      '2027-02-17',
      'planned',
      array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.pedro]}']::uuid[]
    );
  `);
  const carnavalId = carnavalRows[0].id;
  assert(Boolean(carnavalId), "create_season cria temporada com participantes");

  let carnavalParticipants = await query(
    `select count(*)::int as total from public.season_members where season_id = '${carnavalId}' and status = 'active'`,
  );
  assert(carnavalParticipants[0].total === 2, "temporada criada com 2 participantes");

  let invalidSeason = false;
  try {
    await exec(`
      select public.create_season(
        '${familyId}', 'Temporada Inválida', null, '2027-03-01', null, 'planned',
        array['${outsiderMemberId}']::uuid[]
      );
    `);
  } catch {
    invalidSeason = true;
  }
  assert(invalidSeason, "create_season rejeita participante de outra família");
  const invalidCount = await query(
    `select count(*)::int as total from public.seasons where name = 'Temporada Inválida'`,
  );
  assert(invalidCount[0].total === 0, "temporada inválida não foi gravada parcialmente");

  const activeCount = await query(`
    select public.set_season_members(
      '${carnavalId}',
      array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.maria]}', '${carlaId}']::uuid[]
    ) as total;
  `);
  assert(activeCount[0].total === 3, "set_season_members ativa exatamente os escolhidos");

  const removedPedro = await query(`
    select status from public.season_members
    where season_id = '${carnavalId}' and family_member_id = '${memberByUser[USERS.pedro]}'
  `);
  assert(removedPedro[0].status === "removed", "participante retirado vira removed (histórico preservado)");

  await exec(`
    select public.update_season(
      '${carnavalId}', 'Carnaval 2027 (fechado)', 'Fim', '2027-02-05', '2027-02-17', 'closed'
    );
  `);
  const closedRow = await query(`select status from public.seasons where id = '${carnavalId}'`);
  assert(closedRow[0].status === "closed", "update_season encerra a temporada");

  let closedSetMembers = false;
  try {
    await exec(`
      select public.set_season_members(
        '${carnavalId}',
        array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.pedro]}']::uuid[]
      );
    `);
  } catch {
    closedSetMembers = true;
  }
  assert(closedSetMembers, "set_season_members bloqueia temporada encerrada");

  const groupRpcRows = await query(`
    select * from public.create_expense_group(
      '${familyId}', 'Churrasco', 'RPC', array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.maria]}']::uuid[]
    );
  `);
  const groupRpcId = groupRpcRows[0].id;
  let groupMembers = await query(
    `select count(*)::int as total from public.expense_group_members where group_id = '${groupRpcId}'`,
  );
  assert(groupMembers[0].total === 2, "create_expense_group grava integrantes");

  let invalidGroup = false;
  try {
    await exec(`
      select public.update_expense_group(
        '${groupRpcId}', 'Churrasco', 'Inválido', array['${outsiderMemberId}']::uuid[]
      );
    `);
  } catch {
    invalidGroup = true;
  }
  assert(invalidGroup, "update_expense_group rejeita membro de outra família");
  groupMembers = await query(
    `select count(*)::int as total from public.expense_group_members where group_id = '${groupRpcId}'`,
  );
  assert(groupMembers[0].total === 2, "grupo inválido permanece intacto");

  await exec(`
    select public.update_expense_group(
      '${groupRpcId}', 'Churrasco', 'Atualizado', array['${memberByUser[USERS.joao]}']::uuid[]
    );
  `);
  groupMembers = await query(
    `select count(*)::int as total from public.expense_group_members where group_id = '${groupRpcId}'`,
  );
  assert(groupMembers[0].total === 1, "update_expense_group substitui integrantes");

  await exec(`reset role`);

  console.log("16) Auditoria registrada");
  const audit = await query(`
    select count(*)::int as total from public.audit_logs
    where family_id = '${familyId}' and entity_type = 'expenses';
  `);
  assert(audit[0].total >= 1, "despesas geraram trilha de auditoria");

  console.log("17) Vínculo direto por celular (add_family_member_by_phone)");
  const lucasId = "66666666-6666-4666-8666-666666666666";
  await exec(`
    insert into auth.users (id, email, raw_user_meta_data)
    values ('${lucasId}', '5511977776666@celular.choranopix.app', '{}'::jsonb);
  `);

  const initialPhoneProfile = await query(
    `select name from public.profiles where id = '${lucasId}'`,
  );
  assert(
    initialPhoneProfile[0]?.name === "Membro",
    "handle_new_user não usa dígitos brutos como nome do perfil",
  );

  await asUser(USERS.pedro);
  await exec(`set local role authenticated`);
  let nonAdminBlocked = false;
  try {
    await exec(
      `select public.add_family_member_by_phone('${familyId}', '(11) 97777-6666', 'Lucas')`,
    );
  } catch {
    nonAdminBlocked = true;
  }
  assert(nonAdminBlocked, "membro comum não vincula por celular");
  await exec(`reset role`);

  await asUser(USERS.joao);
  await exec(`set local role authenticated`);
  const linkedRows = await query(
    `select public.add_family_member_by_phone('${familyId}', '(11) 97777-6666', 'Lucas Silva') as id`,
  );
  assert(Boolean(linkedRows[0]?.id), "admin vincula usuário criado no Auth pelo celular");

  const updatedPhoneProfile = await query(
    `select name from public.profiles where id = '${lucasId}'`,
  );
  assert(
    updatedPhoneProfile[0]?.name === "Lucas Silva",
    "add_family_member_by_phone grava o nome do integrante no perfil",
  );

  let duplicateBlocked = false;
  try {
    await exec(
      `select public.add_family_member_by_phone('${familyId}', '11977776666', 'Lucas Silva')`,
    );
  } catch {
    duplicateBlocked = true;
  }
  assert(duplicateBlocked, "usuário já ativo não é duplicado");

  let missingBlocked = false;
  try {
    await exec(
      `select public.add_family_member_by_phone('${familyId}', '(11) 90000-0000', 'Alguém')`,
    );
  } catch {
    missingBlocked = true;
  }
  assert(missingBlocked, "celular inexistente retorna erro");
  await exec(`reset role`);

  console.log("17b) Perfis: representante gerencia membros, mas não papéis");
  await asUser(USERS.joao);
  await exec(`set local role authenticated`);
  await exec(`
    update public.family_members set role = 'representative'
    where family_id = '${familyId}' and user_id = '${USERS.ana}';
  `);
  const anaRole = await query(
    `select role from public.family_members where family_id = '${familyId}' and user_id = '${USERS.ana}'`,
  );
  assert(anaRole[0]?.role === "representative", "admin promove membro a representante");
  await exec(`reset role`);

  const ritaId = "77777777-7777-4777-8777-777777777777";
  await exec(`
    insert into auth.users (id, email, raw_user_meta_data)
    values ('${ritaId}', '5511955554444@celular.choranopix.app', '{}'::jsonb);
  `);

  await asUser(USERS.ana);
  await exec(`set local role authenticated`);
  const ritaLinked = await query(
    `select public.add_family_member_by_phone('${familyId}', '(11) 95555-4444', 'Rita') as id`,
  );
  assert(Boolean(ritaLinked[0]?.id), "representante vincula membro pelo celular");

  let representantePromoteBlocked = false;
  try {
    await exec(`
      update public.family_members set role = 'representative'
      where family_id = '${familyId}' and user_id = '${USERS.maria}';
    `);
  } catch {
    representantePromoteBlocked = true;
  }
  assert(representantePromoteBlocked, "representante não promove outro membro");

  let representanteSelfDemoteBlocked = false;
  try {
    await exec(`
      update public.family_members set role = 'member'
      where family_id = '${familyId}' and user_id = '${USERS.ana}';
    `);
  } catch {
    representanteSelfDemoteBlocked = true;
  }
  assert(representanteSelfDemoteBlocked, "representante não altera o próprio papel");

  let representanteRemoveAdminBlocked = false;
  try {
    await exec(`
      update public.family_members set status = 'removed'
      where family_id = '${familyId}' and user_id = '${USERS.joao}';
    `);
  } catch {
    representanteRemoveAdminBlocked = true;
  }
  assert(representanteRemoveAdminBlocked, "representante não remove o administrador");

  await exec(`
    update public.family_members set status = 'removed'
    where family_id = '${familyId}' and user_id = '${USERS.maria}';
    update public.family_members set status = 'active'
    where family_id = '${familyId}' and user_id = '${USERS.maria}';
  `);
  const mariaStatus = await query(
    `select status from public.family_members where family_id = '${familyId}' and user_id = '${USERS.maria}'`,
  );
  assert(mariaStatus[0]?.status === "active", "representante remove e reativa membro");

  const anaBalances = await query(`select * from public.season_balances('${seasonId}')`);
  assert(anaBalances.length > 1, "representante vê o saldo de todos os participantes");
  await exec(`reset role`);

  console.log("18) RPCs transacionais da Etapa 3 (Despesas e comprovantes)");
  await exec(`update public.seasons set status = 'active' where id = '${seasonId}'`);
  await asUser(USERS.pedro);
  await exec(`set local role authenticated`);

  const pedroExpenseRows = await query(`
    select * from public.create_expense(
      '${seasonId}',
      'Gelo e carvão',
      10000,
      null,
      '${memberByUser[USERS.pedro]}',
      '2026-12-26',
      'Compra na esquina',
      array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.pedro]}']::uuid[],
      array[5000, 5000]::bigint[]
    );
  `);
  const pedroExpenseId = pedroExpenseRows[0].id;
  assert(Boolean(pedroExpenseId), "create_expense grava despesa e partes no mesmo commit");

  let mismatchCreateBlocked = false;
  try {
    await exec(`
      select public.create_expense(
        '${seasonId}', 'Soma errada', 10000, null, '${memberByUser[USERS.pedro]}',
        '2026-12-26', null,
        array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.pedro]}']::uuid[],
        array[4000, 5000]::bigint[]
      );
    `);
  } catch {
    mismatchCreateBlocked = true;
  }
  assert(mismatchCreateBlocked, "create_expense rejeita soma diferente do valor");

  const updatedExpenseRows = await query(`
    select * from public.update_expense(
      '${pedroExpenseId}',
      'Gelo, carvão e sal grosso',
      12000,
      null,
      '${memberByUser[USERS.pedro]}',
      '2026-12-27',
      'Atualizado',
      array['${memberByUser[USERS.joao]}', '${memberByUser[USERS.pedro]}', '${memberByUser[USERS.maria]}']::uuid[],
      array[4000, 4000, 4000]::bigint[]
    );
  `);
  assert(
    Number(updatedExpenseRows[0].amount_cents) === 12000,
    "update_expense atualiza valor e partes",
  );

  const receiptRows = await query(`
    select * from public.attach_expense_receipt(
      '${pedroExpenseId}',
      '${familyId}/${pedroExpenseId}/nota.jpg',
      'nota.jpg',
      'image/jpeg',
      2048
    );
  `);
  const receiptId = receiptRows[0].id;
  assert(Boolean(receiptId), "attach_expense_receipt vincula comprovante da família");

  await exec(`reset role`);

  await asUser(USERS.maria);
  await exec(`set local role authenticated`);
  let otherMemberEditBlocked = false;
  try {
    await exec(`
      select public.update_expense(
        '${pedroExpenseId}', 'Invasão', 12000, null, '${memberByUser[USERS.pedro]}',
        '2026-12-27', null,
        array['${memberByUser[USERS.maria]}']::uuid[],
        array[12000]::bigint[]
      );
    `);
  } catch {
    otherMemberEditBlocked = true;
  }
  assert(otherMemberEditBlocked, "membro comum não edita despesa de outro membro");
  await exec(`reset role`);

  await asUser(USERS.pedro);
  await exec(`set local role authenticated`);
  const deletedPathRows = await query(
    `select public.delete_expense_receipt('${receiptId}') as path`,
  );
  assert(
    deletedPathRows[0]?.path === `${familyId}/${pedroExpenseId}/nota.jpg`,
    "delete_expense_receipt remove metadado e devolve storage_path",
  );

  await exec(`select public.cancel_expense('${pedroExpenseId}')`);
  const cancelledCheck = await query(
    `select status from public.expenses where id = '${pedroExpenseId}'`,
  );
  assert(cancelledCheck[0]?.status === "cancelled", "cancel_expense cancela logicamente a despesa");

  const historyRows = await query(
    `select * from public.expense_history('${pedroExpenseId}')`,
  );
  assert(historyRows.length >= 3, "expense_history retorna criação, edição e cancelamento");

  let closedExpenseBlocked = false;
  try {
    await exec(`
      select public.create_expense(
        '${carnavalId}', 'Bloqueada', 5000, null, '${memberByUser[USERS.joao]}',
        '2027-02-06', null,
        array['${memberByUser[USERS.joao]}']::uuid[],
        array[5000]::bigint[]
      );
    `);
  } catch {
    closedExpenseBlocked = true;
  }
  assert(closedExpenseBlocked, "temporada encerrada bloqueia create_expense");
  await exec(`reset role`);

  console.log("19) Visibilidade financeira (Etapa 4)");
  await asUser(USERS.pedro);
  await exec(`set local role authenticated`);
  const pedroBalances = await query(`select * from public.season_balances('${seasonId}')`);
  assert(
    pedroBalances.length === 1 && pedroBalances[0].family_member_id === memberByUser[USERS.pedro],
    "membro comum vê apenas o próprio saldo",
  );
  const pedroSettlements = await query(
    `select * from public.settlements where season_id = '${seasonId}'`,
  );
  assert(
    pedroSettlements.every(
      (row) =>
        row.payer_id === memberByUser[USERS.pedro] ||
        row.receiver_id === memberByUser[USERS.pedro],
    ),
    "membro comum lê apenas acertos em que participa",
  );
  await exec(`reset role`);

  await asUser(USERS.maria);
  await exec(`set local role authenticated`);
  const mariaSuggestions = await query(
    `select * from public.settlement_suggestions('${seasonId}')`,
  );
  assert(
    mariaSuggestions.length === 1 &&
      mariaSuggestions[0].payer_id === memberByUser[USERS.maria],
    "membro comum recebe apenas a sugestão do próprio pagamento",
  );
  await exec(`reset role`);

  await asUser(USERS.joao);
  await exec(`set local role authenticated`);
  const joaoBalances = await query(`select * from public.season_balances('${seasonId}')`);
  const joaoSettlements = await query(
    `select * from public.settlements where season_id = '${seasonId}'`,
  );
  assert(
    joaoBalances.length > 1,
    "representante vê o saldo de todos os participantes",
  );
  assert(joaoSettlements.length >= 1, "representante lê os acertos da temporada");
  await exec(`reset role`);

  console.log("20) Temporadas compartilhadas por famílias");
  await asUser(USERS.carla);
  const carlaFamily = (await query(`select * from public.create_family('Família Silva')`))[0];
  assert(Boolean(carlaFamily.id), "segunda família criada");

  await asUser(USERS.joao);
  const sharedSeason = (
    await query(`
      select * from public.create_season_with_families(
        'Viagem compartilhada', 'Duas famílias rateando', '2027-03-01', '2027-03-10', 'active',
        array['${familyId}', '${carlaFamily.id}']::uuid[]
      );
    `)
  )[0];
  assert(Boolean(sharedSeason.id), "create_season_with_families cria a temporada");

  const familyOverview = await query(
    `select * from public.season_families_overview('${sharedSeason.id}')`,
  );
  assert(familyOverview.length === 2, "temporada lista exatamente as duas famílias");
  assert(
    familyOverview.every((row) => row.member_count >= 1),
    "visão das famílias conta membros ativos",
  );

  const directory = await query(`select * from public.list_family_directory()`);
  assert(
    directory.some((row) => row.id === carlaFamily.id) &&
      directory.some((row) => row.id === familyId),
    "diretório de famílias alimenta o seletor da temporada",
  );

  const sharedExpense = (
    await query(`
      select * from public.create_family_expense(
        '${sharedSeason.id}', 'Aluguel', 10000, null, '${familyId}', '2027-03-02', null
      );
    `)
  )[0];
  const sharedShares = await query(
    `select family_id, share_cents from public.expense_family_shares where expense_id = '${sharedExpense.id}'`,
  );
  assert(
    sharedShares.length === 2 && sharedShares.every((row) => Number(row.share_cents) === 5000),
    "R$ 100 divididos igualmente entre 2 famílias = R$ 50 cada",
  );

  const sharedBalances = await query(
    `select * from public.season_family_balances('${sharedSeason.id}')`,
  );
  const joaoFamilyBalance = sharedBalances.find((row) => row.family_id === familyId);
  const carlaFamilyBalance = sharedBalances.find((row) => row.family_id === carlaFamily.id);
  assert(
    Number(joaoFamilyBalance.net_balance_cents) === 5000 &&
      Number(carlaFamilyBalance.net_balance_cents) === -5000,
    "saldo é apurado por família",
  );

  await asUser(USERS.carla);
  const carlaExpense = (
    await query(`
      select * from public.create_family_expense(
        '${sharedSeason.id}', 'Mercado', 5000, null, '${carlaFamily.id}', '2027-03-03', null
      );
    `)
  )[0];
  assert(Boolean(carlaExpense.id), "família convidada também lança despesas");

  await asUser(USERS.joao);
  const familySuggestions = await query(
    `select * from public.season_family_settlement_suggestions('${sharedSeason.id}')`,
  );
  assert(
    familySuggestions.length === 1 &&
      familySuggestions[0].payer_family_id === carlaFamily.id &&
      familySuggestions[0].receiver_family_id === familyId &&
      Number(familySuggestions[0].amount_cents) === 2500,
    "sugestão de acerto é entre famílias",
  );

  const familySettlement = (
    await query(`
      insert into public.settlements (
        season_id, payer_family_id, receiver_family_id, amount_cents, status, created_by
      ) values (
        '${sharedSeason.id}', '${carlaFamily.id}', '${familyId}', 2500, 'pending', '${USERS.joao}'
      )
      returning id;
    `)
  )[0];
  const pendingFamilyBalances = await query(
    `select * from public.season_family_balances('${sharedSeason.id}')`,
  );
  assert(
    pendingFamilyBalances.every((row) => Number(row.net_balance_cents) !== 0),
    "acerto pendente ainda não altera o saldo",
  );

  await exec(
    `update public.settlements set status = 'confirmed' where id = '${familySettlement.id}'`,
  );
  const settledFamilyBalances = await query(
    `select * from public.season_family_balances('${sharedSeason.id}')`,
  );
  assert(
    settledFamilyBalances.every((row) => Number(row.net_balance_cents) === 0),
    "acerto confirmado zera o saldo das famílias",
  );

  await asUser(USERS.joao);
  let familiesLocked = false;
  try {
    await query(
      `select public.set_season_families('${sharedSeason.id}', array['${familyId}']::uuid[])`,
    );
  } catch {
    familiesLocked = true;
  }
  assert(familiesLocked, "famílias ficam travadas após existir lançamento");

  let shareMismatchRejected = false;
  try {
    await db.transaction(async (tx) => {
      const broken = await tx.query(`
        insert into public.expenses (season_id, description, amount_cents, payer_id, created_by)
        values ('${sharedSeason.id}', 'Cotas erradas', 5000, '${memberByUser[USERS.joao]}', '${USERS.joao}')
        returning id;
      `);
      await tx.exec(`
        insert into public.expense_family_shares (expense_id, family_id, share_cents)
        values ('${broken.rows[0].id}', '${familyId}', 1000);
      `);
    });
  } catch {
    shareMismatchRejected = true;
  }
  assert(shareMismatchRejected, "cotas por família precisam somar o valor da despesa");

  let outsiderShareRejected = false;
  const alienFamily = (
    await query(
      `insert into public.families (name, owner_id) values ('Família de Fora', '${USERS.outsider}') returning id`,
    )
  )[0];
  try {
    await db.transaction(async (tx) => {
      const alien = await tx.query(`
        insert into public.expenses (season_id, description, amount_cents, payer_id, created_by)
        values ('${sharedSeason.id}', 'Família de fora', 4000, '${memberByUser[USERS.joao]}', '${USERS.joao}')
        returning id;
      `);
      await tx.exec(`
        insert into public.expense_family_shares (expense_id, family_id, share_cents) values
          ('${alien.rows[0].id}', '${familyId}', 2000),
          ('${alien.rows[0].id}', '${alienFamily.id}', 2000);
      `);
    });
  } catch {
    outsiderShareRejected = true;
  }
  assert(
    outsiderShareRejected,
    "cota de família que não participa da temporada é rejeitada",
  );

  console.log("21) Famílias gerenciadas (organizador sem vínculo)");
  await asUser(USERS.outsider);
  const managedFamily = (
    await query(`select * from public.create_managed_family('Família Gerenciada')`)
  )[0];
  assert(Boolean(managedFamily.id), "organizador cria família gerenciada");
  assert(managedFamily.owner_id === USERS.outsider, "organizador é o dono da família");

  const managedOwnerMembership = await query(
    `select id from public.family_members where family_id = '${managedFamily.id}' and user_id = '${USERS.outsider}'`,
  );
  assert(
    managedOwnerMembership.length === 0,
    "organizador não entra como membro automaticamente",
  );

  await exec(`
    insert into public.family_members (family_id, user_id, role, status)
    values ('${managedFamily.id}', '${USERS.maria}', 'representative', 'active');
  `);

  await asUser(USERS.outsider);
  await exec(`set role authenticated`);
  const managedVisibleFamilies = await query(
    `select count(*)::int as total from public.families where id = '${managedFamily.id}'`,
  );
  const managedVisibleMembers = await query(
    `select count(*)::int as total from public.family_members where family_id = '${managedFamily.id}'`,
  );
  const managedVisibleProfiles = await query(
    `select count(*)::int as total from public.profiles where id = '${USERS.maria}'`,
  );
  await exec(`
    update public.family_members set status = 'removed'
    where family_id = '${outsiderFamily[0].id}' and user_id = '${USERS.outsider}';
  `);
  const ownerLeft = await query(
    `select status from public.family_members where family_id = '${outsiderFamily[0].id}' and user_id = '${USERS.outsider}'`,
  );
  await exec(`reset role`);

  assert(managedVisibleFamilies[0].total === 1, "dono lê a família mesmo sem vínculo");
  assert(managedVisibleMembers[0].total === 1, "dono lê os membros que gerencia");
  assert(managedVisibleProfiles[0].total === 1, "dono lê o perfil dos membros que gerencia");
  assert(
    ownerLeft[0]?.status === "removed",
    "dono pode sair da família sem perder a administração",
  );

  console.log("23) Subgastos com rateio parcial");
  await asUser(USERS.joao);
  await exec(`set role authenticated`);

  const subSeason = (
    await query(`
      select * from public.create_season_with_families(
        'Temporada Subgastos', 'Teste de subgasto', '2027-06-01', '2027-06-10', 'active',
        array['${familyId}', '${carlaFamily.id}', '${outsiderFamily[0].id}']::uuid[]
      );
    `)
  )[0];
  assert(Boolean(subSeason.id), "temporada com 3 famílias criada para o teste de subgasto");

  await query(`
    select public.sync_season_split_groups(
      '${subSeason.id}',
      '[{"name":"Cerveja","family_ids":["${familyId}","${carlaFamily.id}"]}]'::jsonb
    );
  `);
  const splitGroupRows = await query(
    `select id from public.season_split_groups where season_id = '${subSeason.id}' and name = 'Cerveja'`,
  );
  const cervejaGroupId = splitGroupRows[0]?.id;
  assert(Boolean(cervejaGroupId), "subgasto Cerveja criado com 2 famílias");

  const groupOverview = await query(
    `select name from public.season_split_groups_overview('${subSeason.id}')`,
  );
  assert(
    groupOverview.length === 1 && groupOverview[0].name === "Cerveja",
    "overview lista o subgasto da temporada",
  );

  const beerExpense = (
    await query(`
      select * from public.create_family_expense(
        '${subSeason.id}', 'Cerveja do churrasco', 10000, null, '${familyId}',
        '2027-06-02', null, '${cervejaGroupId}'
      );
    `)
  )[0];
  const beerShares = await query(
    `select family_id, share_cents from public.expense_family_shares
     where expense_id = '${beerExpense.id}' order by family_id`,
  );
  assert(beerShares.length === 2, "despesa do subgasto é rateada apenas entre 2 famílias");
  assert(
    beerShares.every((row) => Number(row.share_cents) === 5000),
    "subgasto divide R$ 100 igualmente entre as 2 famílias",
  );

  const generalExpense = (
    await query(`
      select * from public.create_family_expense(
        '${subSeason.id}', 'Mercado geral', 9000, null, '${familyId}', '2027-06-03', null
      );
    `)
  )[0];
  const generalShares = await query(
    `select share_cents from public.expense_family_shares
     where expense_id = '${generalExpense.id}'`,
  );
  assert(
    generalShares.length === 3 && generalShares.every((row) => Number(row.share_cents) === 3000),
    "despesa sem subgasto continua rateada entre as 3 famílias",
  );

  const subBalances = await query(
    `select * from public.season_family_balances('${subSeason.id}')`,
  );
  const subBalanceByFamily = Object.fromEntries(
    subBalances.map((row) => [row.family_id, row]),
  );
  assert(
    Number(subBalanceByFamily[familyId].paid_cents) === 19000 &&
      Number(subBalanceByFamily[familyId].owed_cents) === 8000 &&
      Number(subBalanceByFamily[familyId].net_balance_cents) === 11000,
    "pagador do subgasto recebe o crédito e deve apenas a própria cota",
  );
  assert(
    Number(subBalanceByFamily[outsiderFamily[0].id].net_balance_cents) === -3000,
    "família fora do subgasto deve apenas o rateio geral",
  );

  let invalidGroupFamily = false;
  try {
    await query(`
      select public.sync_season_split_groups(
        '${subSeason.id}',
        '[{"name":"Viagem","family_ids":["${managedFamily.id}"]}]'::jsonb
      );
    `);
  } catch {
    invalidGroupFamily = true;
  }
  assert(invalidGroupFamily, "subgasto rejeita família que não participa da temporada");

  await query(`
    select public.update_family_expense(
      '${beerExpense.id}', 'Cerveja do churrasco', 10000, null, '${familyId}',
      '2027-06-02', null, null
    );
  `);
  const switchedShares = await query(
    `select share_cents from public.expense_family_shares where expense_id = '${beerExpense.id}'`,
  );
  assert(switchedShares.length === 3, "editar para rateio geral volta a incluir todas as famílias");

  const beerExpense2 = (
    await query(`
      select * from public.create_family_expense(
        '${subSeason.id}', 'Cerveja extra', 8000, null, '${familyId}',
        '2027-06-04', null, '${cervejaGroupId}'
      );
    `)
  )[0];
  await query(`
    select public.attach_expense_receipt(
      '${beerExpense2.id}',
      '${familyId}/${beerExpense2.id}/nota-cerveja.jpg',
      'nota-cerveja.jpg',
      'image/jpeg',
      2048
    );
  `);
  const groupOverviewWithCount = await query(
    `select name, expense_count from public.season_split_groups_overview('${subSeason.id}')`,
  );
  assert(
    groupOverviewWithCount[0]?.expense_count === 1,
    "overview informa a quantidade de lançamentos do subgasto",
  );

  await asUser(USERS.carla);
  await exec(`set role authenticated`);
  let memberDeleteGroupBlocked = false;
  try {
    await query(`select public.sync_season_split_groups('${subSeason.id}', '[]'::jsonb)`);
  } catch {
    memberDeleteGroupBlocked = true;
  }
  assert(
    memberDeleteGroupBlocked,
    "somente o admin organizador exclui subgasto com lançamento",
  );
  await exec(`reset role`);

  await asUser(USERS.joao);
  await exec(`set role authenticated`);
  const deletedGroupPaths = await query(
    `select public.sync_season_split_groups('${subSeason.id}', '[]'::jsonb) as paths`,
  );
  assert(
    String(deletedGroupPaths[0]?.paths).includes(`${familyId}/${beerExpense2.id}/nota-cerveja.jpg`),
    "sync devolve o caminho do comprovante removido",
  );
  const groupGone = await query(
    `select count(*)::int as total from public.season_split_groups where id = '${cervejaGroupId}'`,
  );
  const groupExpenseGone = await query(
    `select count(*)::int as total from public.expenses where id = '${beerExpense2.id}'`,
  );
  assert(groupGone[0].total === 0, "subgasto removido mesmo com lançamento");
  assert(groupExpenseGone[0].total === 0, "lançamentos do subgasto removidos junto");

  let memberDeleteSeasonBlocked = false;
  await asUser(USERS.carla);
  await exec(`set role authenticated`);
  try {
    await query(`select public.delete_season('${subSeason.id}')`);
  } catch {
    memberDeleteSeasonBlocked = true;
  }
  assert(memberDeleteSeasonBlocked, "somente o admin organizador exclui a temporada");
  await exec(`reset role`);

  await asUser(USERS.joao);
  await exec(`set role authenticated`);
  const deletedSeasonPaths = await query(
    `select public.delete_season('${subSeason.id}') as paths`,
  );
  assert(
    deletedSeasonPaths[0]?.paths !== null && deletedSeasonPaths[0]?.paths !== undefined,
    "delete_season devolve os caminhos dos comprovantes",
  );
  const seasonGone = await query(
    `select count(*)::int as total from public.seasons where id = '${subSeason.id}'`,
  );
  const seasonExpensesGone = await query(
    `select count(*)::int as total from public.expenses where season_id = '${subSeason.id}'`,
  );
  const seasonFamiliesGone = await query(
    `select count(*)::int as total from public.season_families where season_id = '${subSeason.id}'`,
  );
  assert(seasonGone[0].total === 0, "temporada excluída");
  assert(seasonExpensesGone[0].total === 0, "despesas da temporada excluídas junto");
  assert(seasonFamiliesGone[0].total === 0, "famílias participantes removidas junto");

  await exec(`reset role`);

  await testLegacyBackfill(files);

  console.log(`\nTodas as ${checks} verificações passaram.`);
  await db.close();
}

/**
 * Regressão: aplicar a 0019 sobre dados legados não pode falhar quando existe
 * despesa cancelada — o guard de update bloqueia alterações nela, então o
 * backfill de payer_family_id precisa desligar o trigger durante a carga.
 * O teste principal roda em banco vazio e não cobre esse caminho.
 */
async function testLegacyBackfill(files) {
  console.log("22) Backfill da 0019 com dados legados (despesa cancelada)");

  const legacyDb = new PGlite();
  const legacyExec = (sql) => legacyDb.exec(sql);
  const legacyQuery = async (sql) => (await legacyDb.query(sql)).rows;

  await applyStubs(legacyDb);

  for (const file of files.filter((name) => name < "20260101000019")) {
    await legacyExec(await readFile(path.join(migrationsDir, file), "utf8"));
  }

  await legacyExec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${USERS.joao}', 'joao@legado.com', '{"name":"João"}'::jsonb);
  `);

  const family = (
    await legacyQuery(`
      insert into public.families (name, owner_id)
      values ('Família Legado', '${USERS.joao}')
      returning id;
    `)
  )[0];
  const member = (
    await legacyQuery(`
      insert into public.family_members (family_id, user_id, role, status)
      values ('${family.id}', '${USERS.joao}', 'admin', 'active')
      returning id;
    `)
  )[0];
  const season = (
    await legacyQuery(`
      insert into public.seasons (family_id, name, start_date, status)
      values ('${family.id}', 'Temporada Legado', '2026-01-01', 'active')
      returning id;
    `)
  )[0];

  await legacyExec(`
    insert into public.season_members (season_id, family_member_id)
    values ('${season.id}', '${member.id}');
  `);

  const expense = (
    await legacyQuery(`
      insert into public.expenses
        (season_id, description, amount_cents, payer_id, created_by, status, deleted_at)
      values
        ('${season.id}', 'Compra cancelada', 5000, '${member.id}', '${USERS.joao}', 'cancelled', now())
      returning id;
    `)
  )[0];

  await legacyExec(`
    insert into public.expense_members (expense_id, family_member_id, share_cents)
    values ('${expense.id}', '${member.id}', 5000);
  `);

  // Antes da correção isto falhava com EXPENSE_CANCELLED no backfill.
  await legacyExec(await readFile(path.join(migrationsDir, "20260101000019_family_seasons.sql"), "utf8"));

  const backfilled = await legacyQuery(
    `select payer_family_id from public.expenses where id = '${expense.id}'`,
  );
  assert(
    backfilled[0].payer_family_id === family.id,
    "backfill preenche a família da despesa cancelada",
  );

  const shares = await legacyQuery(
    `select share_cents from public.expense_family_shares where expense_id = '${expense.id}'`,
  );
  assert(
    shares.length === 1 && Number(shares[0].share_cents) === 5000,
    "backfill cria a cota da família a partir das partes antigas",
  );

  await legacyDb.close();
}

main().catch(async (error) => {
  console.error("\nValidação falhou:");
  console.error(error);
  await db.close();
  process.exit(1);
});
