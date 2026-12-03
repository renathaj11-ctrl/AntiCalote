import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, ReceiptText } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { seasonStatusLabel } from "@/lib/format";
import { appErrorMessage } from "./app-errors";
import { ExpenseForm } from "./expense-form";
import type { FamilyContext } from "./use-family";
import { useSeasons } from "./use-family";
import { useCategories } from "./use-family-admin";
import { useCreateExpense } from "./use-expenses";
import { useSeason, useSeasonFamilies } from "./use-seasons";
import { useSeasonSplitGroups } from "./use-split-groups";

export function SeasonNewExpensePage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const season = useSeason(id);
  const families = useSeasonFamilies(id);
  const splitGroups = useSeasonSplitGroups(id);
  const seasons = useSeasons(family?.family.id);
  const categories = useCategories(family?.family.id);
  const createExpense = useCreateExpense(id);

  const seasonOptions = seasons.data ?? [];

  const activeFamilies = (families.data ?? []).filter((row) => row.status === "active");
  const myFamilyParticipates = activeFamilies.some(
    (row) => row.family_id === family?.family.id,
  );
  const defaultPayerFamilyId =
    (myFamilyParticipates ? family?.family.id : activeFamilies[0]?.family_id) ?? "";
  const seasonClosed = season.data?.status === "closed";

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={`/app/seasons/${id}/expenses`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-900"
      >
        <ArrowLeft className="size-4" />
        Despesas
      </Link>

      <PageHeader
        title="Nova despesa"
        description="A despesa e as cotas por família são gravadas juntas ou não são gravadas."
      />

      {seasonOptions.length > 1 ? (
        <Field label="Temporada" htmlFor="expense-season">
          <Select
            id="expense-season"
            value={id ?? ""}
            onChange={(event) => navigate(`/app/seasons/${event.target.value}/expenses/new`)}
          >
            {seasonOptions.map((option) => (
              <option
                key={option.id}
                value={option.id}
                disabled={option.status === "closed" && option.id !== id}
              >
                {option.name} · {seasonStatusLabel[option.status] ?? option.status}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}

      {seasonClosed ? (
        <Alert tone="warning" title="Temporada encerrada">
          Reabra a temporada na tela inicial para lançar novas despesas.
        </Alert>
      ) : families.isPending || categories.isPending || season.isPending || splitGroups.isPending ? (
        <div className="h-72 animate-pulse rounded-card bg-white" />
      ) : families.isError || categories.isError || season.isError || splitGroups.isError ? (
        <Alert tone="error" title="Não foi possível preparar o formulário">
          {families.error?.message ??
            categories.error?.message ??
            season.error?.message ??
            splitGroups.error?.message}
        </Alert>
      ) : activeFamilies.length === 0 ? (
        <Alert tone="warning" title="Nenhuma família participante">
          Inclua famílias na temporada antes de lançar despesas.
        </Alert>
      ) : !myFamilyParticipates ? (
        <Alert tone="neutral" title="Sua família não participa desta temporada">
          Peça ao organizador para incluir sua família antes de lançar despesas.
        </Alert>
      ) : (
        <ExpenseForm
          families={activeFamilies.map((row) => ({
            id: row.family_id,
            name: row.family_name,
          }))}
          splitGroups={(splitGroups.data ?? []).map((group) => ({
            id: group.group_id,
            name: group.name,
            familyIds: group.family_ids,
          }))}
          categories={categories.data ?? []}
          defaultPayerFamilyId={defaultPayerFamilyId}
          allowReceipt
          submitLabel="Salvar despesa"
          submitting={createExpense.isPending}
          onCancel={() => navigate(`/app/seasons/${id}/expenses`)}
          onSubmit={async (values) => {
            try {
              const result = await createExpense.mutateAsync(values);
              if (result.receiptWarning) {
                toast({
                  tone: "info",
                  title: "Despesa salva, mas o comprovante falhou",
                  description: result.receiptWarning,
                });
              } else {
                toast({ tone: "success", title: "Despesa lançada" });
              }
              navigate(`/app/seasons/${id}/expenses/${result.expense.id}`, { replace: true });
            } catch (cause) {
              toast({
                tone: "error",
                title: "Não foi possível salvar a despesa",
                description: appErrorMessage(cause),
              });
            }
          }}
        />
      )}

      {!seasonClosed && activeFamilies.length > 0 && !myFamilyParticipates ? (
        <Card>
          <CardContent className="flex items-start gap-3 text-sm text-navy-600">
            <ReceiptText className="mt-0.5 size-5 shrink-0 text-brand-700" />
            <p>
              Somente membros de famílias participantes podem lançar despesas. O organizador ajusta
              isso em <span className="font-semibold">Famílias</span>.
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
