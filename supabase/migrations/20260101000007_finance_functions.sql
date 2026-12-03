-- =============================================================================
-- 0007 — Motor financeiro (leitura): saldos e sugestões de transferência
-- =============================================================================
-- Fonte de verdade dos valores exibidos no app. Toda conta é feita em centavos
-- inteiros (BIGINT). A soma dos saldos de uma temporada é sempre zero.
-- =============================================================================

create or replace function public.season_balances(p_season_id uuid)
returns table (
  family_member_id uuid,
  paid_cents bigint,
  owed_cents bigint,
  balance_cents bigint,
  sent_confirmed_cents bigint,
  received_confirmed_cents bigint,
  pending_sent_cents bigint,
  pending_received_cents bigint,
  net_balance_cents bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_family_id uuid;
begin
  select s.family_id into v_family_id from public.seasons s where s.id = p_season_id;

  if v_family_id is null then
    raise exception 'SEASON_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if not public.is_family_member(v_family_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  return query
  with active_expenses as (
    select e.id, e.payer_id, e.amount_cents
    from public.expenses e
    where e.season_id = p_season_id
      and e.status = 'active'
  ),
  paid as (
    select ae.payer_id as member_id, sum(ae.amount_cents)::bigint as cents
    from active_expenses ae
    group by ae.payer_id
  ),
  owed as (
    select em.family_member_id as member_id, sum(em.share_cents)::bigint as cents
    from public.expense_members em
    join active_expenses ae on ae.id = em.expense_id
    group by em.family_member_id
  ),
  sent as (
    select st.payer_id as member_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id and st.status = 'confirmed'
    group by st.payer_id
  ),
  received as (
    select st.receiver_id as member_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id and st.status = 'confirmed'
    group by st.receiver_id
  ),
  pending_sent as (
    select st.payer_id as member_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id and st.status in ('pending', 'contested')
    group by st.payer_id
  ),
  pending_received as (
    select st.receiver_id as member_id, sum(st.amount_cents)::bigint as cents
    from public.settlements st
    where st.season_id = p_season_id and st.status in ('pending', 'contested')
    group by st.receiver_id
  )
  select
    sm.family_member_id,
    coalesce(paid.cents, 0)::bigint,
    coalesce(owed.cents, 0)::bigint,
    (coalesce(paid.cents, 0) - coalesce(owed.cents, 0))::bigint,
    coalesce(sent.cents, 0)::bigint,
    coalesce(received.cents, 0)::bigint,
    coalesce(pending_sent.cents, 0)::bigint,
    coalesce(pending_received.cents, 0)::bigint,
    (
      coalesce(paid.cents, 0) - coalesce(owed.cents, 0)
      + coalesce(sent.cents, 0) - coalesce(received.cents, 0)
    )::bigint
  from public.season_members sm
  left join paid on paid.member_id = sm.family_member_id
  left join owed on owed.member_id = sm.family_member_id
  left join sent on sent.member_id = sm.family_member_id
  left join received on received.member_id = sm.family_member_id
  left join pending_sent on pending_sent.member_id = sm.family_member_id
  left join pending_received on pending_received.member_id = sm.family_member_id
  where sm.season_id = p_season_id
  order by sm.joined_at, sm.family_member_id;
end;
$$;

revoke all on function public.season_balances(uuid) from public, anon;
grant execute on function public.season_balances(uuid) to authenticated;

comment on function public.season_balances(uuid) is
  'Saldo por participante: pago - devido, e saldo líquido após acertos confirmados. '
  'Pendentes aparecem em colunas próprias e NÃO reduzem o saldo.';

-- -----------------------------------------------------------------------------
-- Sugestão de transferências (algoritmo guloso credor↔devedor).
-- Garantias:
--   * nunca sugere valor acima do saldo disponível;
--   * nunca gera valor <= 0;
--   * no máximo N-1 transferências para N participantes com saldo;
--   * se aplicadas, todas as posições terminam zeradas.
-- -----------------------------------------------------------------------------
create or replace function public.settlement_suggestions(p_season_id uuid)
returns table (
  payer_id uuid,
  receiver_id uuid,
  amount_cents bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_creditors uuid[] := '{}';
  v_credits bigint[] := '{}';
  v_debtors uuid[] := '{}';
  v_debts bigint[] := '{}';
  r record;
  i integer := 1;
  j integer := 1;
  v_amount bigint;
  v_creditor_count integer;
  v_debtor_count integer;
begin
  for r in
    select b.family_member_id, b.net_balance_cents
    from public.season_balances(p_season_id) b
    where b.net_balance_cents > 0
    order by b.net_balance_cents desc, b.family_member_id
  loop
    v_creditors := array_append(v_creditors, r.family_member_id);
    v_credits := array_append(v_credits, r.net_balance_cents);
  end loop;

  for r in
    select b.family_member_id, b.net_balance_cents
    from public.season_balances(p_season_id) b
    where b.net_balance_cents < 0
    order by b.net_balance_cents asc, b.family_member_id
  loop
    v_debtors := array_append(v_debtors, r.family_member_id);
    v_debts := array_append(v_debts, -r.net_balance_cents);
  end loop;

  v_creditor_count := coalesce(array_length(v_creditors, 1), 0);
  v_debtor_count := coalesce(array_length(v_debtors, 1), 0);

  while i <= v_creditor_count and j <= v_debtor_count loop
    v_amount := least(v_credits[i], v_debts[j]);

    if v_amount > 0 then
      payer_id := v_debtors[j];
      receiver_id := v_creditors[i];
      amount_cents := v_amount;
      return next;

      v_credits[i] := v_credits[i] - v_amount;
      v_debts[j] := v_debts[j] - v_amount;
    end if;

    if v_credits[i] = 0 then
      i := i + 1;
    end if;
    if v_debts[j] = 0 then
      j := j + 1;
    end if;
  end loop;
end;
$$;

revoke all on function public.settlement_suggestions(uuid) from public, anon;
grant execute on function public.settlement_suggestions(uuid) to authenticated;

comment on function public.settlement_suggestions(uuid) is
  'Sugestões de PIX entre devedores e credores para zerar os saldos líquidos da temporada.';
