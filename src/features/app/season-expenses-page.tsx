import { useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, Paperclip, Plus, Receipt, Search, SlidersHorizontal } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { expenseStatusLabel, formatDate } from "@/lib/format";
import { formatBRL } from "@/lib/money";
import type { FamilyContext } from "./use-family";
import { useCategories } from "./use-family-admin";
import { useSeasonExpenses } from "./use-expenses";
import { useSeason, useSeasonFamilies } from "./use-seasons";
import { useSeasonSplitGroups } from "./use-split-groups";

type StatusFilter = "all" | "active" | "cancelled";

export function SeasonExpensesPage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();
  const season = useSeason(id);
  const families = useSeasonFamilies(id);
  const expenses = useSeasonExpenses(id);
  const splitGroups = useSeasonSplitGroups(id);
  const categories = useCategories(family?.family.id);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [payerFilter, setPayerFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [familyFilter, setFamilyFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const activeFamilies = useMemo(
    () => (families.data ?? []).filter((row) => row.status === "active"),
    [families.data],
  );
  const familyNameById = useMemo(
    () => new Map(activeFamilies.map((row) => [row.family_id, row.family_name])),
    [activeFamilies],
  );
  const categoryById = useMemo(
    () => new Map((categories.data ?? []).map((category) => [category.id, category])),
    [categories.data],
  );
  const splitGroupNameById = useMemo(
    () => new Map((splitGroups.data ?? []).map((group) => [group.group_id, group.name])),
    [splitGroups.data],
  );

  const myFamilyParticipates = activeFamilies.some(
    (row) => row.family_id === family?.family.id,
  );
  const canWrite = season.data?.status !== "closed" && myFamilyParticipates;

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();

    return (expenses.data ?? []).filter((expense) => {
      if (statusFilter !== "all" && expense.status !== statusFilter) return false;
      if (payerFilter && expense.payer_family_id !== payerFilter) return false;
      if (categoryFilter && expense.category_id !== categoryFilter) return false;
      if (familyFilter && !expense.shares.some((share) => share.family_id === familyFilter)) {
        return false;
      }
      if (fromDate && expense.purchased_at < fromDate) return false;
      if (toDate && expense.purchased_at > toDate) return false;
      if (term) {
        const payerName = expense.payer_family_id
          ? (familyNameById.get(expense.payer_family_id) ?? "")
          : "";
        const categoryName = expense.category_id
          ? (categoryById.get(expense.category_id)?.name ?? "")
          : "";
        if (
          !expense.description.toLowerCase().includes(term) &&
          !payerName.toLowerCase().includes(term) &&
          !categoryName.toLowerCase().includes(term)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    categoryById,
    categoryFilter,
    expenses.data,
    familyFilter,
    familyNameById,
    fromDate,
    payerFilter,
    query,
    statusFilter,
    toDate,
  ]);

  const filteredTotal = filtered
    .filter((expense) => expense.status === "active")
    .reduce((sum, expense) => sum + Number(expense.amount_cents), 0);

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
        title="Despesas"
        description="Compras da temporada com família pagadora, rateio e comprovantes."
        action={
          canWrite ? (
            <Link to={`/app/seasons/${id}/expenses/new`}>
              <Button size="sm">
                <Plus className="size-4" />
                Nova
              </Button>
            </Link>
          ) : undefined
        }
      />

      {season.data?.status === "closed" ? (
        <Alert tone="warning" title="Temporada encerrada">
          O histórico continua disponível, mas novas despesas só entram depois de reabrir a
          temporada.
        </Alert>
      ) : null}

      {season.data && season.data.status !== "closed" && !myFamilyParticipates ? (
        <Alert tone="neutral" title="Sua família não participa desta temporada">
          Peça ao organizador para incluir sua família antes de lançar despesas.
        </Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-navy-400" />
              <Input
                className="pl-9"
                placeholder="Buscar por descrição, família ou categoria"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Buscar despesas"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setFiltersOpen((current) => !current)}
              aria-label={filtersOpen ? "Ocultar filtros" : "Mostrar filtros"}
              aria-expanded={filtersOpen}
            >
              <SlidersHorizontal className="size-4" />
            </Button>
          </div>

          {filtersOpen ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                aria-label="Situação"
              >
                <option value="active">Ativas</option>
                <option value="cancelled">Canceladas</option>
                <option value="all">Todas</option>
              </Select>

              <Select
                value={payerFilter}
                onChange={(event) => setPayerFilter(event.target.value)}
                aria-label="Família que pagou"
              >
                <option value="">Todas as pagadoras</option>
                {activeFamilies.map((row) => (
                  <option key={row.family_id} value={row.family_id}>
                    {row.family_name}
                  </option>
                ))}
              </Select>

              <Select
                value={familyFilter}
                onChange={(event) => setFamilyFilter(event.target.value)}
                aria-label="Família no rateio"
              >
                <option value="">Todas no rateio</option>
                {activeFamilies.map((row) => (
                  <option key={row.family_id} value={row.family_id}>
                    {row.family_name}
                  </option>
                ))}
              </Select>

              <Select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                aria-label="Categoria"
              >
                <option value="">Todas as categorias</option>
                {(categories.data ?? [])
                  .filter((category) => category.is_active)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </Select>

              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                  aria-label="Data inicial"
                />
                <span className="text-xs text-navy-400">até</span>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                  aria-label="Data final"
                />
              </div>

              <Button
                type="button"
                variant="ghost"
                className="justify-start"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("active");
                  setPayerFilter("");
                  setCategoryFilter("");
                  setFamilyFilter("");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Limpar filtros
              </Button>
            </div>
          ) : null}

          {expenses.data ? (
            <p className="text-xs text-navy-500">
              {filtered.length} despesa{filtered.length === 1 ? "" : "s"} ·{" "}
              <span className="font-semibold text-navy-700">{formatBRL(filteredTotal)}</span> em
              despesas ativas
            </p>
          ) : null}
        </CardContent>
      </Card>

      {expenses.isError ? (
        <Alert tone="error" title="Não foi possível carregar as despesas">
          {expenses.error.message}
        </Alert>
      ) : expenses.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-24 animate-pulse rounded-card bg-white" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="size-6" />}
          title={expenses.data.length === 0 ? "Nenhuma despesa lançada" : "Nada encontrado"}
          description={
            expenses.data.length === 0
              ? "Lance a primeira compra da temporada. O valor é dividido igualmente entre as famílias."
              : "Ajuste os filtros para ver outras despesas."
          }
          action={
            canWrite && expenses.data.length === 0 ? (
              <Link to={`/app/seasons/${id}/expenses/new`}>
                <Button size="sm">
                  <Plus className="size-4" />
                  Nova despesa
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((expense) => {
            const payerName = expense.payer_family_id
              ? familyNameById.get(expense.payer_family_id)
              : null;
            const category = expense.category_id ? categoryById.get(expense.category_id) : null;
            const splitGroupName = expense.split_group_id
              ? splitGroupNameById.get(expense.split_group_id)
              : null;
            const myShare = expense.shares.find(
              (share) => share.family_id === family?.family.id,
            );

            return (
              <li key={expense.id}>
                <Link
                  to={`/app/seasons/${id}/expenses/${expense.id}`}
                  className="block rounded-card border border-navy-100/80 bg-white p-4 shadow-[var(--shadow-card)] transition-colors hover:border-brand-200 hover:bg-brand-50/20"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-navy-900">
                          {expense.description}
                        </p>
                        {expense.status === "cancelled" ? (
                          <Badge tone="neutral">{expenseStatusLabel.cancelled}</Badge>
                        ) : null}
                        {splitGroupName ? <Badge tone="blue">{splitGroupName}</Badge> : null}
                      </div>
                      <p className="mt-0.5 text-xs text-navy-500">
                        {formatDate(expense.purchased_at)}
                        {payerName ? ` · pagou ${payerName}` : ""}
                        {category ? ` · ${category.name}` : ""}
                      </p>
                      <p className="mt-1.5 text-xs text-navy-500">
                        Dividida entre {expense.shares.length}{" "}
                        {expense.shares.length === 1 ? "família" : "famílias"}
                        {myShare ? (
                          <>
                            {" "}
                            · cota da sua família{" "}
                            <span className="font-semibold text-navy-700">
                              {formatBRL(myShare.share_cents)}
                            </span>
                          </>
                        ) : expense.split_group_id ? (
                          <> · sua família não participa deste subgasto</>
                        ) : null}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="font-bold tracking-tight text-navy-900">
                        {formatBRL(Number(expense.amount_cents))}
                      </p>
                      {expense.receiptCount > 0 ? (
                        <span className="mt-1 inline-flex items-center gap-1 text-[0.7rem] text-navy-500">
                          <Paperclip className="size-3" />
                          {expense.receiptCount}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
