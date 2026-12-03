import { useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  FileText,
  History,
  Paperclip,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  Users,
} from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import {
  expenseStatusLabel,
  formatDate,
  formatTimestampDate,
} from "@/lib/format";
import { formatBRL } from "@/lib/money";
import { appErrorMessage } from "./app-errors";
import { ExpenseForm, type ExpenseFormInitial } from "./expense-form";
import type { FamilyContext } from "./use-family";
import { useCategories } from "./use-family-admin";
import {
  useAttachReceipt,
  useCancelExpense,
  useDeleteReceipt,
  useExpenseDetail,
  useUpdateExpense,
  validateReceiptFile,
} from "./use-expenses";
import { useSeason, useSeasonFamilies } from "./use-seasons";
import { useSeasonSplitGroups } from "./use-split-groups";

export function SeasonExpenseDetailPage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id, expenseId } = useParams<{ id: string; expenseId: string }>();
  const { user } = useAuth();
  const { toast } = useToast();

  const season = useSeason(id);
  const detail = useExpenseDetail(expenseId);
  const families = useSeasonFamilies(id);
  const splitGroups = useSeasonSplitGroups(id);
  const categories = useCategories(family?.family.id);

  const updateExpense = useUpdateExpense(id, expenseId);
  const cancelExpense = useCancelExpense(id, expenseId);
  const attachReceipt = useAttachReceipt(id, family?.family.id, expenseId);
  const deleteReceipt = useDeleteReceipt(id, expenseId);

  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [receiptToRemove, setReceiptToRemove] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  const categoryById = useMemo(
    () => new Map((categories.data ?? []).map((category) => [category.id, category])),
    [categories.data],
  );

  const expense = detail.data?.expense;
  const activeFamilies = useMemo(
    () => (families.data ?? []).filter((row) => row.status === "active"),
    [families.data],
  );
  const familyNameById = useMemo(
    () => new Map(activeFamilies.map((row) => [row.family_id, row.family_name])),
    [activeFamilies],
  );
  const splitGroupNameById = useMemo(
    () => new Map((splitGroups.data ?? []).map((group) => [group.group_id, group.name])),
    [splitGroups.data],
  );

  const canEdit = Boolean(
    expense &&
      season.data?.status !== "closed" &&
      expense.status === "active" &&
      (family?.isAdmin || expense.created_by === user?.id),
  );

  const initial: ExpenseFormInitial | undefined = expense
    ? {
        description: expense.description,
        amountCents: Number(expense.amount_cents),
        categoryId: expense.category_id,
        payerFamilyId:
          expense.payer_family_id ??
          detail.data?.shares[0]?.family_id ??
          activeFamilies[0]?.family_id ??
          "",
        purchasedAt: expense.purchased_at,
        notes: expense.notes,
        splitGroupId: expense.split_group_id,
      }
    : undefined;

  const payerFamilyName = expense?.payer_family_id
    ? (familyNameById.get(expense.payer_family_id) ?? "Família")
    : "Família";

  const handleReceiptFile = async (file: File | null) => {
    if (!file) return;
    const validationError = validateReceiptFile(file);
    if (validationError) {
      setReceiptError(validationError);
      return;
    }

    setReceiptError(null);
    try {
      await attachReceipt.mutateAsync(file);
      toast({ tone: "success", title: "Comprovante anexado" });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível anexar o comprovante",
        description: appErrorMessage(cause),
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={`/app/seasons/${id}/expenses`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-900"
      >
        <ArrowLeft className="size-4" />
        Despesas
      </Link>

      {detail.isPending ? (
        <div className="h-72 animate-pulse rounded-card bg-white" />
      ) : detail.isError || !detail.data || !expense ? (
        <Alert tone="error" title="Despesa não encontrada">
          Ela pode ter sido removida ou você não participa desta temporada.
        </Alert>
      ) : (
        <>
          <PageHeader
            title={expense.description}
            description={`${formatDate(expense.purchased_at)} · ${detail.data.shares.length} família${
              detail.data.shares.length === 1 ? "" : "s"
            } na divisão`}
            action={
              <div className="flex items-center gap-2">
                <Badge tone={expense.status === "active" ? "green" : "neutral"}>
                  {expenseStatusLabel[expense.status] ?? expense.status}
                </Badge>
                {canEdit ? (
                  <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                    <Pencil className="size-4" />
                    <span className="hidden sm:inline">Editar</span>
                  </Button>
                ) : null}
              </div>
            }
          />

          {expense.status === "cancelled" ? (
            <Alert tone="neutral" title="Despesa cancelada">
              Ela não entra nos saldos da temporada, mas continua no histórico.
            </Alert>
          ) : null}

          <Card>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-navy-500 uppercase">
                    Valor total
                  </p>
                  <p className="text-2xl font-bold tracking-tight text-navy-900">
                    {formatBRL(Number(expense.amount_cents))}
                  </p>
                </div>
                {canEdit ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-red-700"
                    onClick={() => setCancelOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Cancelar despesa
                  </Button>
                ) : null}
              </div>

              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="flex items-start gap-2">
                  <Users className="mt-0.5 size-4 shrink-0 text-navy-400" />
                  <div>
                    <p className="text-xs text-navy-500">Família que pagou</p>
                    <p className="font-medium text-navy-900">{payerFamilyName}</p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <CalendarDays className="mt-0.5 size-4 shrink-0 text-navy-400" />
                  <div>
                    <p className="text-xs text-navy-500">Data da compra</p>
                    <p className="font-medium text-navy-900">{formatDate(expense.purchased_at)}</p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <FileText className="mt-0.5 size-4 shrink-0 text-navy-400" />
                  <div>
                    <p className="text-xs text-navy-500">Categoria</p>
                    <p className="font-medium text-navy-900">
                      {expense.category_id
                        ? (categoryById.get(expense.category_id)?.name ?? "Categoria")
                        : "Sem categoria"}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <ReceiptText className="mt-0.5 size-4 shrink-0 text-navy-400" />
                  <div>
                    <p className="text-xs text-navy-500">Rateio</p>
                    <p className="font-medium text-navy-900">
                      {expense.split_group_id
                        ? `Subgasto ${
                            splitGroupNameById.get(expense.split_group_id) ?? "removido"
                          }`
                        : `Igual entre ${detail.data.shares.length} família${
                            detail.data.shares.length === 1 ? "" : "s"
                          }`}
                    </p>
                  </div>
                </div>
              </div>

              {expense.notes ? (
                <p className="rounded-xl bg-navy-50 px-3.5 py-3 text-sm leading-relaxed text-navy-700">
                  {expense.notes}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Divisão</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-1.5">
                {detail.data.shares.map((share) => {
                  const isPayer = share.family_id === expense.payer_family_id;
                  return (
                    <li
                      key={share.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-navy-100 px-3.5 py-2.5"
                    >
                      <span className="flex items-center gap-1.5 text-sm font-medium text-navy-800">
                        {familyNameById.get(share.family_id) ?? "Família"}
                        {isPayer ? (
                          <span className="text-[0.7rem] font-semibold text-brand-700">
                            pagou
                          </span>
                        ) : null}
                      </span>
                      <span className="text-sm font-semibold text-navy-900">
                        {formatBRL(Number(share.share_cents))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Comprovantes</CardTitle>
              {canEdit ? (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
                  <Plus className="size-3.5" />
                  {attachReceipt.isPending ? "Enviando…" : "Anexar"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                    className="sr-only"
                    disabled={attachReceipt.isPending}
                    onChange={(event) => {
                      void handleReceiptFile(event.target.files?.[0] ?? null);
                      event.target.value = "";
                    }}
                  />
                </label>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {receiptError ? <Alert tone="error">{receiptError}</Alert> : null}

              {detail.data.receipts.length === 0 ? (
                <p className="text-sm text-navy-500">Nenhum comprovante anexado.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {detail.data.receipts.map((receipt) => (
                    <li
                      key={receipt.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-navy-100 px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Paperclip className="size-4 shrink-0 text-navy-400" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-navy-900">
                            {receipt.file_name}
                          </p>
                          <p className="text-xs text-navy-500">
                            {Math.max(1, Math.round(Number(receipt.file_size) / 1024))} KB
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {receipt.signedUrl ? (
                          <a
                            href={receipt.signedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                          >
                            Abrir
                          </a>
                        ) : null}
                        {canEdit ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-red-700"
                            onClick={() => setReceiptToRemove(receipt.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <History className="size-4 text-navy-500" />
              <CardTitle>Histórico</CardTitle>
            </CardHeader>
            <CardContent>
              {detail.data.history.length === 0 ? (
                <p className="text-sm text-navy-500">Nenhuma alteração registrada.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {detail.data.history.map((entry) => (
                    <li key={entry.id} className="flex gap-3">
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" />
                      <div>
                        <p className="text-sm font-medium text-navy-900">
                          {entry.action === "expenses.insert"
                            ? "Despesa criada"
                            : entry.action === "expenses.update"
                              ? "Despesa alterada"
                              : entry.action}
                        </p>
                        <p className="text-xs text-navy-500">
                          {entry.actor_name} · {formatTimestampDate(entry.created_at)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {initial ? (
            <Modal
              open={editOpen}
              onClose={() => setEditOpen(false)}
              title="Editar despesa"
              description="Alterar o valor exige uma divisão que some exatamente o novo total."
              size="lg"
            >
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
                defaultPayerFamilyId={initial.payerFamilyId}
                initial={initial}
                submitLabel="Salvar alterações"
                submitting={updateExpense.isPending}
                onCancel={() => setEditOpen(false)}
                onSubmit={async (values) => {
                  try {
                    await updateExpense.mutateAsync(values);
                    setEditOpen(false);
                    toast({ tone: "success", title: "Despesa atualizada" });
                  } catch (cause) {
                    toast({
                      tone: "error",
                      title: "Não foi possível atualizar a despesa",
                      description: appErrorMessage(cause),
                    });
                  }
                }}
              />
            </Modal>
          ) : null}

          <Modal
            open={cancelOpen}
            onClose={() => setCancelOpen(false)}
            title="Cancelar despesa?"
            description="Ela deixa de entrar nos saldos, mas o registro e o histórico continuam preservados."
            footer={
              <>
                <Button variant="outline" onClick={() => setCancelOpen(false)}>
                  Voltar
                </Button>
                <Button
                  variant="danger"
                  loading={cancelExpense.isPending}
                  onClick={async () => {
                    try {
                      await cancelExpense.mutateAsync();
                      setCancelOpen(false);
                      toast({ tone: "success", title: "Despesa cancelada" });
                    } catch (cause) {
                      toast({
                        tone: "error",
                        title: "Não foi possível cancelar",
                        description: appErrorMessage(cause),
                      });
                    }
                  }}
                >
                  Cancelar despesa
                </Button>
              </>
            }
          />

          <Modal
            open={Boolean(receiptToRemove)}
            onClose={() => setReceiptToRemove(null)}
            title="Remover comprovante?"
            description="O arquivo deixa de aparecer nesta despesa."
            footer={
              <>
                <Button variant="outline" onClick={() => setReceiptToRemove(null)}>
                  Voltar
                </Button>
                <Button
                  variant="danger"
                  loading={deleteReceipt.isPending}
                  onClick={async () => {
                    if (!receiptToRemove) return;
                    try {
                      await deleteReceipt.mutateAsync(receiptToRemove);
                      setReceiptToRemove(null);
                      toast({ tone: "success", title: "Comprovante removido" });
                    } catch (cause) {
                      toast({
                        tone: "error",
                        title: "Não foi possível remover o comprovante",
                        description: appErrorMessage(cause),
                      });
                    }
                  }}
                >
                  Remover
                </Button>
              </>
            }
          />
        </>
      )}
    </div>
  );
}
