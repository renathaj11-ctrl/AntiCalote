import { Link, useOutletContext, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  CircleDollarSign,
  ReceiptText,
  Scale,
  Users,
  Wallet,
} from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/layout";
import { formatBRL } from "@/lib/money";
import type { FamilyBalanceRow } from "@/lib/database.types";
import type { FamilyContext } from "./use-family";
import { useSeasonExpenseTotals, useSeasonFamilyBalances } from "./use-finance";
import { useSeason, useSeasonFamilies } from "./use-seasons";

function balanceLabel(cents: number): string {
  if (cents > 0) return "a receber";
  if (cents < 0) return "a pagar";
  return "equilibrado";
}

function BalanceRow({
  balance,
  isMine,
  memberCount,
}: {
  balance: FamilyBalanceRow;
  isMine: boolean;
  memberCount: number | null;
}) {
  const paid = Number(balance.paid_cents);
  const owed = Number(balance.owed_cents);
  const net = Number(balance.net_balance_cents);
  const pending = Number(balance.pending_sent_cents) - Number(balance.pending_received_cents);

  return (
    <Card className={isMine ? "border-brand-200 bg-brand-50/20" : undefined}>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-navy-900">{balance.family_name}</p>
              {isMine ? <Badge tone="green">sua família</Badge> : null}
              {memberCount !== null ? (
                <span className="text-xs text-navy-500">
                  {memberCount} membro{memberCount === 1 ? "" : "s"}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-navy-500">
              Pagou {formatBRL(paid)} · deve {formatBRL(owed)}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p
              className={`text-lg font-bold tracking-tight ${
                net > 0 ? "text-emerald-700" : net < 0 ? "text-red-700" : "text-navy-900"
              }`}
            >
              {formatBRL(Math.abs(net))}
            </p>
            <p className="text-[0.7rem] font-medium text-navy-500">{balanceLabel(net)}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-lg bg-navy-50 px-2.5 py-2">
            <p className="text-navy-500">Saldo das despesas</p>
            <p className="mt-0.5 font-semibold text-navy-800">
              {formatBRL(Number(balance.balance_cents))}
            </p>
          </div>
          <div className="rounded-lg bg-navy-50 px-2.5 py-2">
            <p className="text-navy-500">Acertos enviados</p>
            <p className="mt-0.5 font-semibold text-navy-800">
              {formatBRL(Number(balance.sent_confirmed_cents))}
            </p>
          </div>
          <div className="rounded-lg bg-navy-50 px-2.5 py-2">
            <p className="text-navy-500">Acertos recebidos</p>
            <p className="mt-0.5 font-semibold text-navy-800">
              {formatBRL(Number(balance.received_confirmed_cents))}
            </p>
          </div>
          <div className={`rounded-lg px-2.5 py-2 ${pending === 0 ? "bg-navy-50" : "bg-amber-50"}`}>
            <p className={pending === 0 ? "text-navy-500" : "text-amber-700"}>Pendentes</p>
            <p className="mt-0.5 font-semibold text-navy-800">
              {formatBRL(Math.abs(pending))}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function SeasonBalancesPage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();
  const season = useSeason(id);
  const families = useSeasonFamilies(id);
  const balances = useSeasonFamilyBalances(id);
  const totals = useSeasonExpenseTotals(id);

  const memberCountByFamily = new Map(
    (families.data ?? []).map((row) => [row.family_id, row.member_count]),
  );
  const activeFamilyCount = (families.data ?? []).filter(
    (row) => row.status === "active",
  ).length;

  const sumBalances = (balances.data ?? []).reduce(
    (sum, row) => sum + Number(row.balance_cents),
    0,
  );
  const netBalances = (balances.data ?? []).reduce(
    (sum, row) => sum + Number(row.net_balance_cents),
    0,
  );
  const allSettled = Boolean(balances.data && balances.data.length > 0 && netBalances === 0);

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={`/app/seasons/${id}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-900"
      >
        <ArrowLeft className="size-4" />
        {season.data?.name ?? "Temporada"}
      </Link>

      <PageHeader
        title="Saldos"
        description="Quanto cada família pagou, deve e tem a receber nesta temporada."
        action={
          allSettled ? (
            <Badge tone="green">
              <CheckCircle2 className="size-3.5" />
              Tudo acertado
            </Badge>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-navy-500">
              <ReceiptText className="size-4" />
              <span className="text-xs font-medium">Gasto total</span>
            </div>
            <p className="mt-1 text-xl font-bold tracking-tight text-navy-900">
              {totals.isPending ? "—" : formatBRL(totals.data?.totalCents ?? 0)}
            </p>
            <p className="mt-0.5 text-xs text-navy-500">
              {totals.data?.expenseCount ?? 0} despesa{(totals.data?.expenseCount ?? 0) === 1 ? "" : "s"} ativa
              {(totals.data?.expenseCount ?? 0) === 1 ? "" : "s"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-navy-500">
              <Scale className="size-4" />
              <span className="text-xs font-medium">Soma dos saldos</span>
            </div>
            <p className="mt-1 text-xl font-bold tracking-tight text-navy-900">
              {formatBRL(sumBalances)}
            </p>
            <p className="mt-0.5 text-xs text-navy-500">Sempre zero quando tudo está lançado.</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-navy-500">
              <Wallet className="size-4" />
              <span className="text-xs font-medium">Famílias</span>
            </div>
            <p className="mt-1 text-xl font-bold tracking-tight text-navy-900">
              {families.isPending ? "—" : activeFamilyCount}
            </p>
            <p className="mt-0.5 text-xs text-navy-500">Rateando a temporada</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-navy-500">
              <CircleDollarSign className="size-4" />
              <span className="text-xs font-medium">Acertos pendentes</span>
            </div>
            <p className="mt-1 text-xl font-bold tracking-tight text-navy-900">
              {formatBRL(
                (balances.data ?? []).reduce(
                  (sum, row) => sum + Number(row.pending_sent_cents),
                  0,
                ),
              )}
            </p>
            <p className="mt-0.5 text-xs text-navy-500">Pendentes ou contestados</p>
          </CardContent>
        </Card>
      </div>

      {balances.isError ? (
        <Alert tone="error" title="Não foi possível carregar os saldos">
          {balances.error.message}
        </Alert>
      ) : balances.isPending || families.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-28 animate-pulse rounded-card bg-white" />
          ))}
        </div>
      ) : (balances.data?.length ?? 0) === 0 ? (
        <Alert tone="neutral" title="Nenhum saldo para mostrar">
          A temporada ainda não tem famílias participantes ou despesas.
        </Alert>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-navy-900">Por família</h2>
            <Link to={`/app/seasons/${id}/settlements`}>
              <Button variant="outline" size="sm">
                <ArrowLeftRight className="size-4" />
                Acertos
              </Button>
            </Link>
          </div>

          {balances.data!.map((balance) => (
            <BalanceRow
              key={balance.family_id}
              balance={balance}
              isMine={balance.family_id === family?.family.id}
              memberCount={memberCountByFamily.get(balance.family_id) ?? null}
            />
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Como o saldo é calculado</CardTitle>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-navy-600">
          <p>
            <span className="font-semibold text-navy-900">
              Saldo da família = total pago − total devido.
            </span>{" "}
            Cada despesa é dividida igualmente entre as famílias. Acertos confirmados entram no saldo
            líquido; pendentes ou contestados aparecem separados e não quitam a dívida.
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-navy-500">
            <Users className="size-3.5" />
            A divisão entre os membros de uma mesma família acontece fora do app.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
