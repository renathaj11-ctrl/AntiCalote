import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CircleSlash,
  Plus,
  ReceiptText,
  X,
} from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import {
  formatTimestampDate,
  settlementStatusLabel,
  settlementStatusTone,
} from "@/lib/format";
import { formatBRL, formatCents, parseBRLToCents } from "@/lib/money";
import type { SettlementRow, SettlementStatus } from "@/lib/database.types";
import { appErrorMessage } from "./app-errors";
import type { FamilyContext } from "./use-family";
import {
  useCreateSettlement,
  useSeasonFamilySettlementSuggestions,
  useSeasonSettlements,
  useUpdateSettlementStatus,
} from "./use-finance";
import { useSeason, useSeasonFamilies } from "./use-seasons";

type SettlementFormValue = {
  payerFamilyId: string;
  receiverFamilyId: string;
  amountCents: number;
};

function SettlementFormModal({
  open,
  onClose,
  families,
  currentFamilyId,
  isOrganizer,
  initial,
  submitting,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  families: Array<{ id: string; name: string }>;
  currentFamilyId: string;
  isOrganizer: boolean;
  initial: SettlementFormValue | null;
  submitting: boolean;
  onSubmit: (value: SettlementFormValue) => Promise<void>;
}) {
  const [payerFamilyId, setPayerFamilyId] = useState(
    initial?.payerFamilyId ?? currentFamilyId,
  );
  const [receiverFamilyId, setReceiverFamilyId] = useState(initial?.receiverFamilyId ?? "");
  const [amountText, setAmountText] = useState(
    initial ? formatCents(initial.amountCents) : "",
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPayerFamilyId(initial?.payerFamilyId ?? currentFamilyId);
    setReceiverFamilyId(
      initial?.receiverFamilyId ??
        families.find((item) => item.id !== currentFamilyId)?.id ??
        "",
    );
    setAmountText(initial ? formatCents(initial.amountCents) : "");
    setError(null);
  }, [currentFamilyId, families, initial, open]);

  const receiverOptions = families.filter((item) => item.id !== payerFamilyId);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!payerFamilyId) {
      setError("Selecione a família que vai pagar.");
      return;
    }
    if (!receiverFamilyId) {
      setError("Selecione a família que vai receber.");
      return;
    }
    if (payerFamilyId === receiverFamilyId) {
      setError("Pagador e recebedor precisam ser famílias diferentes.");
      return;
    }

    const amountCents = parseBRLToCents(amountText);
    if (!amountCents) {
      setError("Informe um valor válido maior que zero.");
      return;
    }

    await onSubmit({ payerFamilyId, receiverFamilyId, amountCents });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar acerto"
      description="Registre o PIX feito entre famílias. O valor só quita a dívida depois da confirmação de quem recebeu."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Field label="Família que pagou" htmlFor="settlement-payer">
          <Select
            id="settlement-payer"
            value={payerFamilyId}
            onChange={(event) => {
              const nextPayer = event.target.value;
              setPayerFamilyId(nextPayer);
              if (receiverFamilyId === nextPayer) {
                setReceiverFamilyId(
                  families.find((item) => item.id !== nextPayer)?.id ?? "",
                );
              }
            }}
            disabled={!isOrganizer}
          >
            {families.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Família que recebeu" htmlFor="settlement-receiver">
          <Select
            id="settlement-receiver"
            value={receiverFamilyId}
            onChange={(event) => setReceiverFamilyId(event.target.value)}
          >
            <option value="">Selecione</option>
            {receiverOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Valor (R$)" htmlFor="settlement-amount" hint="Ex.: 150,00">
          <Input
            id="settlement-amount"
            inputMode="decimal"
            placeholder="0,00"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            required
          />
        </Field>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={submitting}>
            Registrar acerto
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SeasonSettlementsPage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { toast } = useToast();

  const season = useSeason(id);
  const seasonFamilies = useSeasonFamilies(id);
  const settlements = useSeasonSettlements(id);
  const suggestions = useSeasonFamilySettlementSuggestions(id);
  const createSettlement = useCreateSettlement(id);
  const updateStatus = useUpdateSettlementStatus(id);

  const [formState, setFormState] = useState<SettlementFormValue | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const activeFamilies = useMemo(
    () =>
      (seasonFamilies.data ?? [])
        .filter((row) => row.status === "active")
        .map((row) => ({ id: row.family_id, name: row.family_name })),
    [seasonFamilies.data],
  );
  const familyNameById = useMemo(
    () => new Map(activeFamilies.map((item) => [item.id, item.name])),
    [activeFamilies],
  );

  const seasonOpen = season.data?.status !== "closed";
  const currentFamilyId = family?.family.id ?? "";
  const isOrganizer = Boolean(
    family?.isAdmin && season.data?.family_id === currentFamilyId,
  );
  const myFamilyParticipates = activeFamilies.some((item) => item.id === currentFamilyId);
  const canCreate = seasonOpen && Boolean(family?.canManageMembers) && myFamilyParticipates;

  const nameOf = (familyId: string | null) =>
    familyId ? (familyNameById.get(familyId) ?? "Família") : "—";

  const openForm = (initial: SettlementFormValue | null) => {
    setFormState(initial);
    setFormOpen(true);
  };

  const changeStatus = async (settlement: SettlementRow, status: SettlementStatus) => {
    try {
      await updateStatus.mutateAsync({ settlementId: settlement.id, status });
      toast({
        tone: "success",
        title:
          status === "confirmed"
            ? "Acerto confirmado"
            : status === "contested"
              ? "Acerto contestado"
              : "Acerto cancelado",
      });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível alterar o acerto",
        description: appErrorMessage(cause),
      });
    }
  };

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
        title="Acertos"
        description="Transferências sugeridas entre famílias e o registro dos PIX."
        action={
          canCreate ? (
            <Button size="sm" onClick={() => openForm(null)}>
              <Plus className="size-4" />
              Novo
            </Button>
          ) : undefined
        }
      />

      {season.data?.status === "closed" ? (
        <Alert tone="warning" title="Temporada encerrada">
          O histórico de acertos continua visível, mas novos pagamentos só entram depois de reabrir
          a temporada.
        </Alert>
      ) : null}

      {seasonOpen && !myFamilyParticipates ? (
        <Alert tone="neutral" title="Sua família não participa desta temporada">
          Peça ao organizador para incluir sua família antes de registrar acertos.
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center gap-2">
          <ArrowLeftRight className="size-4 text-navy-500" />
          <CardTitle>Transferências sugeridas</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-xs leading-relaxed text-navy-500">
            As sugestões consideram somente acertos confirmados. O representante da família paga e o
            representante da família recebedora confirma.
          </p>

          {suggestions.isError ? (
            <Alert tone="error" title="Não foi possível calcular as sugestões">
              {suggestions.error.message}
            </Alert>
          ) : suggestions.isPending ? (
            <div className="h-16 animate-pulse rounded-xl bg-navy-50" />
          ) : (suggestions.data?.length ?? 0) === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-brand-100 bg-brand-50/60 px-3.5 py-3">
              <Check className="size-4 shrink-0 text-brand-700" />
              <p className="text-sm font-medium text-brand-900">
                Nenhuma transferência pendente. As contas estão acertadas.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {suggestions.data!.map((suggestion) => {
                const canRegister =
                  canCreate &&
                  (isOrganizer || suggestion.payer_family_id === currentFamilyId);
                return (
                  <li
                    key={`${suggestion.payer_family_id}-${suggestion.receiver_family_id}-${suggestion.amount_cents}`}
                    className="flex flex-col gap-2 rounded-xl border border-navy-100 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-navy-900">
                        {nameOf(suggestion.payer_family_id)}
                      </span>
                      <span className="text-navy-400">→</span>
                      <span className="font-semibold text-navy-900">
                        {nameOf(suggestion.receiver_family_id)}
                      </span>
                      <span className="ml-1 font-bold text-brand-700">
                        {formatBRL(Number(suggestion.amount_cents))}
                      </span>
                    </div>
                    {canRegister ? (
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() =>
                          openForm({
                            payerFamilyId: suggestion.payer_family_id,
                            receiverFamilyId: suggestion.receiver_family_id,
                            amountCents: Number(suggestion.amount_cents),
                          })
                        }
                      >
                        <ReceiptText className="size-4" />
                        Registrar
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {settlements.isError ? (
        <Alert tone="error" title="Não foi possível carregar os acertos">
          {settlements.error.message}
        </Alert>
      ) : settlements.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1].map((index) => (
            <div key={index} className="h-24 animate-pulse rounded-card bg-white" />
          ))}
        </div>
      ) : (settlements.data?.length ?? 0) === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight className="size-6" />}
          title="Nenhum acerto registrado"
          description="Quando uma família fizer um PIX para acertar a temporada, registre aqui para acompanhar a confirmação."
        />
      ) : (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-navy-900">Acertos registrados</h2>

          {settlements.data!.map((settlement) => {
            const isReceiver = settlement.receiver_family_id === currentFamilyId;
            const canConfirm =
              seasonOpen &&
              (isReceiver || isOrganizer) &&
              (settlement.status === "pending" || settlement.status === "contested");
            const canContest =
              seasonOpen &&
              (isReceiver || isOrganizer) &&
              settlement.status === "pending";
            const canCancel =
              seasonOpen &&
              (isOrganizer || settlement.created_by === user?.id) &&
              (settlement.status === "pending" || settlement.status === "contested");

            return (
              <Card key={settlement.id}>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-navy-700">
                        <span className="font-semibold text-navy-900">
                          {nameOf(settlement.payer_family_id)}
                        </span>{" "}
                        pagou para{" "}
                        <span className="font-semibold text-navy-900">
                          {nameOf(settlement.receiver_family_id)}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-navy-500">
                        Registrado em {formatTimestampDate(settlement.created_at)}
                        {settlement.confirmed_at
                          ? ` · confirmado em ${formatTimestampDate(settlement.confirmed_at)}`
                          : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-bold tracking-tight text-navy-900">
                        {formatBRL(Number(settlement.amount_cents))}
                      </p>
                      <Badge
                        tone={settlementStatusTone[settlement.status] ?? "neutral"}
                        className="mt-1"
                      >
                        {settlementStatusLabel[settlement.status] ?? settlement.status}
                      </Badge>
                    </div>
                  </div>

                  {canConfirm || canContest || canCancel ? (
                    <div className="flex flex-wrap gap-2 border-t border-navy-100 pt-3">
                      {canConfirm ? (
                        <Button
                          size="sm"
                          loading={updateStatus.isPending}
                          onClick={() => void changeStatus(settlement, "confirmed")}
                        >
                          <Check className="size-4" />
                          Confirmar recebimento
                        </Button>
                      ) : null}
                      {canContest ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-amber-700"
                          disabled={updateStatus.isPending}
                          onClick={() => void changeStatus(settlement, "contested")}
                        >
                          <CircleSlash className="size-4" />
                          Contestar
                        </Button>
                      ) : null}
                      {canCancel ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-700"
                          disabled={updateStatus.isPending}
                          onClick={() => void changeStatus(settlement, "cancelled")}
                        >
                          <X className="size-4" />
                          Cancelar
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <SettlementFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        families={activeFamilies}
        currentFamilyId={currentFamilyId}
        isOrganizer={isOrganizer}
        initial={formState}
        submitting={createSettlement.isPending}
        onSubmit={async (value) => {
          try {
            await createSettlement.mutateAsync(value);
            setFormOpen(false);
            toast({
              tone: "success",
              title: "Acerto registrado",
              description: "Fica pendente até a família recebedora confirmar.",
            });
          } catch (cause) {
            toast({
              tone: "error",
              title: "Não foi possível registrar o acerto",
              description: appErrorMessage(cause),
            });
          }
        }}
      />
    </div>
  );
}
