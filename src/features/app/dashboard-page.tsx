import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  ArrowLeftRight,
  ArrowRight,
  Plus,
  Receipt,
  Scale,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { Badge, Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDateRange, seasonStatusLabel, seasonStatusTone, todayInSaoPaulo } from "@/lib/format";
import { formatBRL } from "@/lib/money";
import { isPlaceholderProfileName } from "@/lib/phone";
import { getSupabase } from "@/lib/supabase";
import type { SeasonRow } from "@/lib/database.types";
import { cn } from "@/lib/utils";
import { useSeasonFamilyBalances, useSeasonExpenseTotals } from "./use-finance";
import { useCreateFamily, useSeasons, type FamilyContext } from "./use-family";

const familySchema = z.object({
  userName: z.string().trim().min(2, "Informe seu nome com pelo menos 2 caracteres.").max(80),
  name: z.string().trim().min(2, "Informe um nome com pelo menos 2 caracteres.").max(80),
});

type FamilyValues = z.infer<typeof familySchema>;

/**
 * Temporada usada nos cards e atalhos do início:
 * - uma única temporada → ela;
 * - várias → a que cobre o dia de hoje (preferindo a ativa);
 * - nenhuma cobrindo hoje → a ativa; senão, a mais recente.
 */
function pickSummarySeason(seasons: SeasonRow[]): SeasonRow | undefined {
  if (seasons.length <= 1) return seasons[0];

  const today = todayInSaoPaulo();
  const coveringToday = seasons.filter(
    (season) =>
      season.start_date <= today && (!season.end_date || season.end_date >= today),
  );

  if (coveringToday.length > 0) {
    return coveringToday.find((season) => season.status === "active") ?? coveringToday[0];
  }

  return seasons.find((season) => season.status === "active") ?? seasons[0];
}

function StatCard({
  to,
  icon,
  label,
  value,
  hint,
  valueClassName,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  valueClassName?: string;
}) {
  return (
    <Link
      to={to}
      className="group block h-full rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
    >
      <Card className="h-full transition-colors group-hover:border-brand-200 group-hover:bg-brand-50/40">
        <CardContent className="flex h-full flex-col p-4">
          <div className="flex items-center justify-between gap-2 text-navy-500">
            <div className="flex items-center gap-2">
              {icon}
              <span className="text-xs font-medium">{label}</span>
            </div>
            <ArrowRight className="size-3.5 shrink-0 text-navy-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-700" />
          </div>
          <p
            className={cn(
              "mt-1 text-xl font-bold tracking-tight text-navy-900",
              valueClassName,
            )}
          >
            {value}
          </p>
          {hint ? <p className="mt-0.5 text-xs text-navy-500">{hint}</p> : null}
        </CardContent>
      </Card>
    </Link>
  );
}

function OnboardingCard() {
  const createFamily = useCreateFamily();
  const { toast } = useToast();
  const { profile, user, refreshProfile } = useAuth();
  const initialUserName = isPlaceholderProfileName(profile?.name) ? "" : (profile?.name ?? "");

  const form = useForm<FamilyValues>({
    resolver: zodResolver(familySchema),
    defaultValues: { userName: initialUserName, name: "" },
  });

  const submit = form.handleSubmit(async (values) => {
    try {
      if (user) {
        const { error: profileError } = await getSupabase()
          .from("profiles")
          .update({ name: values.userName.trim() })
          .eq("id", user.id);

        if (profileError) throw new Error(profileError.message);
        await refreshProfile();
      }

      await createFamily.mutateAsync(values.name);
      toast({ tone: "success", title: "Família criada", description: "Agora crie sua primeira temporada." });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível criar a família",
        description: cause instanceof Error ? cause.message : undefined,
      });
    }
  });

  return (
    <div className="mx-auto max-w-xl">
      <Card className="overflow-hidden">
        <div className="bg-navy-950 px-6 py-7 text-white">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[0.7rem] font-semibold tracking-wide text-brand-200 uppercase">
            <Sparkles className="size-3.5" /> Primeiro acesso
          </span>
          <h1 className="mt-3 text-xl font-bold tracking-tight">
            {isPlaceholderProfileName(profile?.name)
              ? "Olá! Vamos configurar seu acesso?"
              : `Olá, ${profile?.name.split(" ")[0]}. Vamos criar sua família?`}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-navy-300">
            A família é o espaço que reúne membros, temporadas e despesas. Você será o
            administrador responsável.
          </p>
        </div>

        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <Field
              label="Seu nome"
              htmlFor="user-name"
              error={form.formState.errors.userName?.message}
              hint="Como você quer aparecer para a família."
            >
              <Input
                id="user-name"
                autoFocus={!initialUserName}
                autoComplete="name"
                placeholder="Ex.: Felipe"
                aria-invalid={Boolean(form.formState.errors.userName)}
                {...form.register("userName")}
              />
            </Field>

            <Field
              label="Nome da família"
              htmlFor="family-name"
              error={form.formState.errors.name?.message}
              hint="Ex.: Família Schneider, Casa da Praia, Turma do Natal."
            >
              <Input
                id="family-name"
                autoFocus={Boolean(initialUserName)}
                placeholder="Família Schneider"
                aria-invalid={Boolean(form.formState.errors.name)}
                {...form.register("name")}
              />
            </Field>

            <Button type="submit" size="lg" loading={form.formState.isSubmitting}>
              Criar família
              <ArrowRight className="size-4" />
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function CompleteProfileNameCard({ familyId }: { familyId: string }) {
  const { user, refreshProfile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!user || trimmed.length < 2) {
      toast({
        tone: "error",
        title: "Informe seu nome",
        description: "Use pelo menos 2 caracteres.",
      });
      return;
    }

    setSaving(true);
    try {
      const { error } = await getSupabase()
        .from("profiles")
        .update({ name: trimmed })
        .eq("id", user.id);
      if (error) throw new Error(error.message);

      await refreshProfile();
      await queryClient.invalidateQueries({ queryKey: ["family-context", user.id] });
      await queryClient.invalidateQueries({ queryKey: ["family-members", familyId] });
      toast({ tone: "success", title: "Nome salvo" });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível salvar seu nome",
        description: cause instanceof Error ? cause.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-brand-200 bg-brand-50/60">
      <CardContent className="flex flex-col gap-3">
        <div>
          <p className="text-sm font-semibold text-navy-900">Defina seu nome de exibição</p>
          <p className="text-xs leading-relaxed text-navy-600">
            Seu perfil ainda está sem nome definido. Informe como você quer aparecer na família.
          </p>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
          <Input
            placeholder="Seu nome (ex.: Felipe)"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="Seu nome"
          />
          <Button type="submit" loading={saving} disabled={name.trim().length < 2}>
            Salvar nome
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function DashboardPage() {
  const family = useOutletContext<FamilyContext | null>();
  const seasons = useSeasons(family?.family.id);
  const { profile } = useAuth();

  const summarySeason = useMemo(() => pickSummarySeason(seasons.data ?? []), [seasons.data]);
  const balances = useSeasonFamilyBalances(summarySeason?.id);
  const totals = useSeasonExpenseTotals(summarySeason?.id);
  const balancesHref = summarySeason
    ? `/app/seasons/${summarySeason.id}/balances`
    : "/app/seasons";

  const hasPlaceholderName = isPlaceholderProfileName(profile?.name);
  const firstName = hasPlaceholderName ? null : profile?.name?.split(" ")[0];

  if (!family) return <OnboardingCard />;

  const myBalance = balances.data?.find(
    (row) => row.family_id === family.family.id,
  );
  const myNet = Number(myBalance?.net_balance_cents ?? 0);
  const visibleBalances = balances.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={firstName ? `Olá, ${firstName}` : "Olá!"}
        action={
          <Badge
            tone={family.isAdmin ? "green" : family.isRepresentative ? "blue" : "neutral"}
          >
            {family.roleLabel}
          </Badge>
        }
      />

      {hasPlaceholderName ? <CompleteProfileNameCard familyId={family.family.id} /> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          to="/app/family"
          icon={<Users className="size-4" />}
          label="Membros"
          value={family.members.length}
          valueClassName="text-2xl"
        />

        <StatCard
          to={balancesHref}
          icon={<Receipt className="size-4" />}
          label="Gasto na temporada"
          value={totals.isPending ? "—" : formatBRL(totals.data?.totalCents ?? 0)}
          hint={
            <>
              {totals.data?.expenseCount ?? 0} despesa
              {(totals.data?.expenseCount ?? 0) === 1 ? "" : "s"} ativa
              {(totals.data?.expenseCount ?? 0) === 1 ? "" : "s"}
            </>
          }
        />

        <StatCard
          to={balancesHref}
          icon={<Wallet className="size-4" />}
          label="Gastos da família"
          value={myBalance ? formatBRL(Number(myBalance.paid_cents)) : "—"}
          hint="lançamentos da sua família"
        />

        <StatCard
          to={balancesHref}
          icon={<Scale className="size-4" />}
          label="Saldo da família"
          value={myBalance ? formatBRL(Math.abs(myNet)) : "—"}
          valueClassName={
            myNet > 0 ? "text-emerald-700" : myNet < 0 ? "text-red-700" : undefined
          }
          hint={myNet > 0 ? "a receber" : myNet < 0 ? "a pagar" : "equilibrado"}
        />
      </div>

      {summarySeason ? (
        <Card>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-navy-900">Financeiro da temporada</h2>
                  <Badge tone={seasonStatusTone[summarySeason.status] ?? "neutral"}>
                    {seasonStatusLabel[summarySeason.status] ?? summarySeason.status}
                  </Badge>
                </div>
                <p className="mt-0.5 text-sm text-navy-500">
                  {summarySeason.name} ·{" "}
                  {formatDateRange(summarySeason.start_date, summarySeason.end_date)}
                </p>
              </div>
              <Link to={`/app/seasons/${summarySeason.id}/balances`}>
                <Button variant="outline" size="sm">
                  Ver saldos
                </Button>
              </Link>
            </div>

            {balances.isError || totals.isError ? (
              <Alert tone="error" title="Não foi possível carregar os valores">
                {balances.error?.message ?? totals.error?.message}
              </Alert>
            ) : balances.isPending || totals.isPending ? (
              <div className="h-24 animate-pulse rounded-xl bg-navy-50" />
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-xl border border-navy-100 bg-navy-50/60 px-3.5 py-3">
                    <p className="text-xs font-medium text-navy-500">Pago pela sua família</p>
                    <p className="mt-0.5 text-lg font-bold text-navy-900">
                      {myBalance ? formatBRL(Number(myBalance.paid_cents)) : "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-navy-100 bg-navy-50/60 px-3.5 py-3">
                    <p className="text-xs font-medium text-navy-500">Cota da sua família</p>
                    <p className="mt-0.5 text-lg font-bold text-navy-900">
                      {myBalance ? formatBRL(Number(myBalance.owed_cents)) : "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-navy-100 bg-navy-50/60 px-3.5 py-3">
                    <p className="text-xs font-medium text-navy-500">Gasto total da temporada</p>
                    <p className="mt-0.5 text-lg font-bold text-navy-900">
                      {formatBRL(totals.data?.totalCents ?? 0)}
                    </p>
                  </div>
                </div>

                {visibleBalances.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-navy-200 px-3.5 py-3 text-sm text-navy-500">
                    Você ainda não tem saldo nesta temporada.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-navy-900">
                        Pago e devido por família
                      </h3>
                      <span className="text-xs text-navy-500">Visão completa</span>
                    </div>

                    <ul className="flex flex-col gap-1.5">
                      {visibleBalances.map((balance) => {
                        const net = Number(balance.net_balance_cents);
                        const isMine = balance.family_id === family.family.id;

                        return (
                          <li
                            key={balance.family_id}
                            className={`flex flex-col gap-1 rounded-xl border px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                              isMine
                                ? "border-brand-200 bg-brand-50/40"
                                : "border-navy-100 bg-white"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-navy-900">
                                  {balance.family_name}
                                </span>
                                {isMine ? <Badge tone="green">sua família</Badge> : null}
                              </div>
                              <p className="text-xs text-navy-500">
                                Pagou {formatBRL(Number(balance.paid_cents))} · deve{" "}
                                {formatBRL(Number(balance.owed_cents))}
                              </p>
                            </div>
                            <div className="text-left sm:text-right">
                              <p
                                className={`text-sm font-bold ${
                                  net > 0
                                    ? "text-brand-700"
                                    : net < 0
                                      ? "text-red-700"
                                      : "text-navy-900"
                                }`}
                              >
                                {formatBRL(Math.abs(net))}
                              </p>
                              <p className="text-[0.7rem] text-navy-500">
                                {net > 0 ? "a receber" : net < 0 ? "a pagar" : "equilibrado"}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </>
            )}

            <div className="grid gap-2 sm:grid-cols-3">
              <Link
                to={`/app/seasons/${summarySeason.id}/expenses`}
                className="flex items-center gap-2.5 rounded-xl border border-navy-100 px-3.5 py-2.5 text-sm font-medium text-navy-700 transition-colors hover:border-brand-200 hover:bg-brand-50/40"
              >
                <Receipt className="size-4 text-brand-700" />
                Despesas
              </Link>
              <Link
                to={`/app/seasons/${summarySeason.id}/balances`}
                className="flex items-center gap-2.5 rounded-xl border border-navy-100 px-3.5 py-2.5 text-sm font-medium text-navy-700 transition-colors hover:border-brand-200 hover:bg-brand-50/40"
              >
                <Scale className="size-4 text-brand-700" />
                Saldos
              </Link>
              <Link
                to={`/app/seasons/${summarySeason.id}/settlements`}
                className="flex items-center gap-2.5 rounded-xl border border-navy-100 px-3.5 py-2.5 text-sm font-medium text-navy-700 transition-colors hover:border-brand-200 hover:bg-brand-50/40"
              >
                <ArrowLeftRight className="size-4 text-brand-700" />
                Acertos
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-navy-900">Temporadas</h2>
              <p className="text-sm text-navy-500">Natal, verão, Carnaval — cada uma com suas contas.</p>
            </div>
            <Link to="/app/seasons" className="shrink-0">
              <Button variant="outline" size="sm">
                Ver todas
              </Button>
            </Link>
          </div>

          {seasons.isPending ? (
            <div className="flex flex-col gap-2">
              <div className="h-14 animate-pulse rounded-xl bg-navy-50" />
              <div className="h-14 animate-pulse rounded-xl bg-navy-50" />
            </div>
          ) : seasons.isError ? (
            <Alert tone="error" title="Não foi possível carregar as temporadas">
              {seasons.error.message}
            </Alert>
          ) : seasons.data.length === 0 ? (
            <div className="rounded-xl border border-dashed border-navy-200 p-5 text-center">
              <p className="text-sm font-semibold text-navy-800">Nenhuma temporada ainda</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-navy-500">
                Crie a primeira temporada e escolha os participantes para começar a lançar despesas.
              </p>
              <Link to="/app/seasons" className="mt-3 inline-block">
                <Button size="sm" variant="subtle">
                  <Plus className="size-4" />
                  Criar temporada
                </Button>
              </Link>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {seasons.data.slice(0, 5).map((season) => (
                <li key={season.id}>
                  <Link
                    to={`/app/seasons/${season.id}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-navy-100 px-3.5 py-3 transition-colors hover:border-brand-200 hover:bg-brand-50/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{season.name}</p>
                      <p className="mt-0.5 text-xs text-navy-500">
                        {formatDateRange(season.start_date, season.end_date)}
                      </p>
                    </div>
                    <Badge tone={seasonStatusTone[season.status] ?? "neutral"}>
                      {seasonStatusLabel[season.status] ?? season.status}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
