import { useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Check, FileUp, Info, Paperclip, Trash2 } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import type { CategoryRow } from "@/lib/database.types";
import { todayInSaoPaulo } from "@/lib/format";
import { formatBRL, formatCents, parseBRLToCents, splitAmountCents } from "@/lib/money";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  validateReceiptFile,
  type SaveExpenseInput,
} from "./use-expenses";

export type ExpenseFormFamily = {
  id: string;
  name: string;
};

/** Subgasto da temporada: rateio restrito às famílias informadas. */
export type ExpenseFormSplitGroup = {
  id: string;
  name: string;
  familyIds: string[];
};

export type ExpenseFormInitial = {
  description: string;
  amountCents: number;
  categoryId: string | null;
  payerFamilyId: string;
  purchasedAt: string;
  notes: string | null;
  splitGroupId: string | null;
};

export function ExpenseForm({
  families,
  categories,
  defaultPayerFamilyId,
  initial,
  splitGroups = [],
  allowReceipt = false,
  submitLabel,
  submitting,
  onSubmit,
  onCancel,
}: {
  families: ExpenseFormFamily[];
  categories: CategoryRow[];
  defaultPayerFamilyId: string;
  initial?: ExpenseFormInitial;
  splitGroups?: ExpenseFormSplitGroup[];
  allowReceipt?: boolean;
  submitLabel: string;
  submitting: boolean;
  onSubmit: (values: SaveExpenseInput & { receiptFile?: File | null }) => Promise<void>;
  onCancel?: () => void;
}) {
  const [description, setDescription] = useState(initial?.description ?? "");
  const [amountText, setAmountText] = useState(
    initial ? formatCents(initial.amountCents) : "",
  );
  const [purchasedAt, setPurchasedAt] = useState(initial?.purchasedAt ?? todayInSaoPaulo());
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const [payerFamilyId, setPayerFamilyId] = useState(
    initial?.payerFamilyId ?? defaultPayerFamilyId,
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [splitGroupId, setSplitGroupId] = useState(initial?.splitGroupId ?? "");

  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const amountCents = useMemo(() => parseBRLToCents(amountText), [amountText]);

  const selectedGroup = useMemo(
    () => splitGroups.find((group) => group.id === splitGroupId),
    [splitGroups, splitGroupId],
  );

  const splitFamilies = useMemo(() => {
    if (!selectedGroup) return families;
    const allowed = new Set(selectedGroup.familyIds);
    return families.filter((family) => allowed.has(family.id));
  }, [families, selectedGroup]);

  const split = useMemo(() => {
    if (!amountCents) {
      return { parts: [] as number[], error: null as string | null };
    }
    if (splitFamilies.length === 0) {
      return { parts: [], error: "O subgasto selecionado não tem famílias participantes." };
    }
    if (amountCents < splitFamilies.length) {
      return {
        parts: [],
        error: `O valor precisa ser de pelo menos ${formatBRL(splitFamilies.length)} (1 centavo por família).`,
      };
    }
    return { parts: splitAmountCents(amountCents, splitFamilies.length), error: null };
  }, [amountCents, splitFamilies.length]);

  const handleFileChange = (file: File | null) => {
    setReceiptError(null);
    if (!file) {
      setReceiptFile(null);
      return;
    }
    const err = validateReceiptFile(file);
    if (err) {
      setReceiptError(err);
      setReceiptFile(null);
      return;
    }
    setReceiptFile(file);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!description.trim()) {
      setFormError("Informe a descrição da despesa.");
      return;
    }
    if (!amountCents) {
      setFormError("Informe um valor válido maior que zero (ex.: 150,00).");
      return;
    }
    if (!payerFamilyId) {
      setFormError("Selecione a família que pagou a despesa.");
      return;
    }
    if (split.error) {
      setFormError(split.error);
      return;
    }

    await onSubmit({
      description: description.trim(),
      amountCents,
      categoryId: categoryId || null,
      payerFamilyId,
      purchasedAt,
      notes: notes.trim() ? notes.trim() : null,
      splitGroupId: splitGroupId || null,
      receiptFile: allowReceipt ? receiptFile : undefined,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Dados da compra</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field label="Descrição" htmlFor="expense-description">
            <Input
              id="expense-description"
              placeholder="Ex.: Mercado da semana, Peixaria, Gasolina"
              maxLength={200}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              required
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valor (R$)" htmlFor="expense-amount" hint="Ex.: 300,00 ou 45,90">
              <Input
                id="expense-amount"
                inputMode="decimal"
                placeholder="0,00"
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                required
              />
            </Field>

            <Field label="Data da compra" htmlFor="expense-date">
              <Input
                id="expense-date"
                type="date"
                value={purchasedAt}
                onChange={(event) => setPurchasedAt(event.target.value)}
                required
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Família que pagou"
              htmlFor="expense-payer"
              hint="Quem adiantou o valor nesta compra."
            >
              <Select
                id="expense-payer"
                value={payerFamilyId}
                onChange={(event) => setPayerFamilyId(event.target.value)}
                required
              >
                {families.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Categoria" htmlFor="expense-category">
              <Select
                id="expense-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Sem categoria</option>
                {categories
                  .filter((category) => category.is_active || category.id === categoryId)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>

          <Field label="Observações (opcional)" htmlFor="expense-notes">
            <Textarea
              id="expense-notes"
              placeholder="Detalhes da compra, itens extras, etc."
              maxLength={2000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Divisão entre famílias</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field
            label="Tipo de rateio"
            htmlFor="expense-split-group"
            hint="Geral divide entre todas as famílias. Um subgasto divide apenas entre as famílias escolhidas nele."
          >
            <Select
              id="expense-split-group"
              value={splitGroupId}
              onChange={(event) => setSplitGroupId(event.target.value)}
            >
              <option value="">Geral — todas as famílias</option>
              {splitGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} · {group.familyIds.length} família
                  {group.familyIds.length === 1 ? "" : "s"}
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50/60 px-3.5 py-3">
            <Info className="mt-0.5 size-4 shrink-0 text-brand-700" />
            <p className="text-xs leading-relaxed text-brand-900">
              {selectedGroup
                ? `Subgasto "${selectedGroup.name}": dividido apenas entre ${
                    splitFamilies.length === 1
                      ? "1 família"
                      : `as ${splitFamilies.length} famílias`
                  } dele. As demais famílias da temporada não entram nesta conta.`
                : `Rateio geral: dividido igualmente entre ${
                    families.length === 1
                      ? "a única família"
                      : `as ${families.length} famílias`
                  } da temporada. Cada família organiza internamente como divide entre seus membros.`}
            </p>
          </div>

          <div className="rounded-xl border border-navy-100 bg-navy-50/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-wide text-navy-500 uppercase">
                Prévia por família
              </p>
              {amountCents ? (
                <Badge tone={split.error ? "red" : "green"}>
                  {splitFamilies.length} família{splitFamilies.length === 1 ? "" : "s"}
                </Badge>
              ) : null}
            </div>

            {!amountCents ? (
              <p className="mt-2 text-xs text-navy-500">
                Informe o valor da despesa para visualizar quanto cabe a cada família.
              </p>
            ) : split.error ? (
              <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                {split.error}
              </p>
            ) : (
              <ul className="mt-2.5 flex flex-col gap-1.5">
                {splitFamilies.map((item, index) => (
                  <li key={item.id} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-1.5 text-navy-700">
                      <Check className="size-3.5 text-brand-600" />
                      {item.name}
                    </span>
                    <span className="font-semibold text-navy-900">
                      {formatBRL(split.parts[index] ?? 0)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {allowReceipt ? (
        <Card>
          <CardHeader>
            <CardTitle>Comprovante (opcional)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-xs leading-relaxed text-navy-500">
              Foto da nota fiscal ou PDF (até 10 MB). Armazenado no bucket privado da temporada.
            </p>

            {receiptError ? <Alert tone="error">{receiptError}</Alert> : null}

            {receiptFile ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/50 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Paperclip className="size-4 shrink-0 text-brand-700" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-navy-900">{receiptFile.name}</p>
                    <p className="text-xs text-navy-500">
                      {(receiptFile.size / 1024).toFixed(0)} KB
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-red-700 hover:bg-red-50"
                  onClick={() => handleFileChange(null)}
                >
                  <Trash2 className="size-4" />
                  Remover
                </Button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-navy-300 bg-navy-50/40 px-4 py-4 text-sm font-medium text-navy-700 transition-colors hover:border-brand-400 hover:bg-brand-50/40">
                <FileUp className="size-4 text-brand-700" />
                Tirar foto ou escolher arquivo
                <input
                  type="file"
                  accept={ALLOWED_RECEIPT_MIME_TYPES.join(",")}
                  className="sr-only"
                  onChange={(event) => handleFileChange(event.target.files?.[0] ?? null)}
                />
              </label>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
        ) : null}
        <Button type="submit" size="lg" loading={submitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
