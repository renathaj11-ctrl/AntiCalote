import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ExpenseFamilyShareRow,
  ExpenseHistoryRow,
  ExpenseReceiptRow,
  ExpenseRow,
} from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";

export const ALLOWED_RECEIPT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const;

export const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024;

export type ExpenseListItem = ExpenseRow & {
  shares: ExpenseFamilyShareRow[];
  receiptCount: number;
};

export type ExpenseReceiptWithUrl = ExpenseReceiptRow & {
  signedUrl: string | null;
};

export type ExpenseDetailData = {
  expense: ExpenseRow;
  shares: ExpenseFamilyShareRow[];
  receipts: ExpenseReceiptWithUrl[];
  history: ExpenseHistoryRow[];
};

export type SaveExpenseInput = {
  description: string;
  amountCents: number;
  categoryId: string | null;
  payerFamilyId: string;
  purchasedAt: string;
  notes: string | null;
  /** Nulo = rateio geral entre todas as famílias; senão, apenas o subgasto. */
  splitGroupId: string | null;
};

export function validateReceiptFile(file: File): string | null {
  if (!ALLOWED_RECEIPT_MIME_TYPES.includes(file.type as (typeof ALLOWED_RECEIPT_MIME_TYPES)[number])) {
    return "Formato não suportado. Envie JPG, PNG, WebP, HEIC ou PDF.";
  }
  if (file.size <= 0 || file.size > MAX_RECEIPT_SIZE_BYTES) {
    return "O comprovante deve ter no máximo 10 MB.";
  }
  return null;
}

function fileExtension(file: File): string {
  const byName = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (byName && byName.length <= 5) return byName;
  if (file.type === "application/pdf") return "pdf";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
}

async function uploadAndAttachReceipt(input: {
  familyId: string;
  expenseId: string;
  file: File;
}): Promise<ExpenseReceiptRow> {
  const validationError = validateReceiptFile(input.file);
  if (validationError) throw new Error(validationError);

  const supabase = getSupabase();
  const ext = fileExtension(input.file);
  const path = `${input.familyId}/${input.expenseId}/${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await supabase.storage.from("receipts").upload(path, input.file, {
    contentType: input.file.type,
    upsert: false,
  });

  if (uploadError) throw new Error(uploadError.message);

  const { data, error: attachError } = await supabase.rpc("attach_expense_receipt", {
    p_expense_id: input.expenseId,
    p_storage_path: path,
    p_file_name: input.file.name || `comprovante.${ext}`,
    p_mime_type: input.file.type,
    p_file_size: input.file.size,
  });

  if (attachError) {
    await supabase.storage.from("receipts").remove([path]).catch(() => undefined);
    throw new Error(attachError.message);
  }

  return data;
}

export function useSeasonExpenses(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-expenses", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<ExpenseListItem[]> => {
      const supabase = getSupabase();

      const { data: expenses, error } = await supabase
        .from("expenses")
        .select("*")
        .eq("season_id", seasonId!)
        .order("purchased_at", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw new Error(error.message);
      if (!expenses || expenses.length === 0) return [];

      const expenseIds = expenses.map((expense) => expense.id);

      const [{ data: shares, error: sharesError }, { data: receipts, error: receiptsError }] =
        await Promise.all([
          supabase.from("expense_family_shares").select("*").in("expense_id", expenseIds),
          supabase.from("expense_receipts").select("id, expense_id").in("expense_id", expenseIds),
        ]);

      if (sharesError) throw new Error(sharesError.message);
      if (receiptsError) throw new Error(receiptsError.message);

      const sharesByExpense = new Map<string, ExpenseFamilyShareRow[]>();
      for (const share of shares ?? []) {
        const current = sharesByExpense.get(share.expense_id) ?? [];
        current.push(share);
        sharesByExpense.set(share.expense_id, current);
      }

      const receiptCountByExpense = new Map<string, number>();
      for (const receipt of receipts ?? []) {
        receiptCountByExpense.set(
          receipt.expense_id,
          (receiptCountByExpense.get(receipt.expense_id) ?? 0) + 1,
        );
      }

      return expenses.map((expense) => ({
        ...expense,
        shares: sharesByExpense.get(expense.id) ?? [],
        receiptCount: receiptCountByExpense.get(expense.id) ?? 0,
      }));
    },
  });
}

export function useExpenseDetail(expenseId: string | undefined) {
  return useQuery({
    queryKey: ["expense-detail", expenseId],
    enabled: Boolean(expenseId),
    queryFn: async (): Promise<ExpenseDetailData> => {
      const supabase = getSupabase();

      const { data: expense, error } = await supabase
        .from("expenses")
        .select("*")
        .eq("id", expenseId!)
        .single();

      if (error) throw new Error(error.message);

      const [sharesResult, receiptsResult, historyResult] = await Promise.all([
        supabase.from("expense_family_shares").select("*").eq("expense_id", expenseId!),
        supabase
          .from("expense_receipts")
          .select("*")
          .eq("expense_id", expenseId!)
          .order("created_at", { ascending: true }),
        supabase.rpc("expense_history", { p_expense_id: expenseId! }),
      ]);

      if (sharesResult.error) throw new Error(sharesResult.error.message);
      if (receiptsResult.error) throw new Error(receiptsResult.error.message);
      if (historyResult.error) throw new Error(historyResult.error.message);

      const receipts = await Promise.all(
        (receiptsResult.data ?? []).map(async (receipt): Promise<ExpenseReceiptWithUrl> => {
          const { data: signed } = await supabase.storage
            .from("receipts")
            .createSignedUrl(receipt.storage_path, 300);

          return {
            ...receipt,
            signedUrl: signed?.signedUrl ?? null,
          };
        }),
      );

      return {
        expense,
        shares: sharesResult.data ?? [],
        receipts,
        history: historyResult.data ?? [],
      };
    },
    retry: false,
  });
}

export function useCreateExpense(seasonId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SaveExpenseInput & { receiptFile?: File | null }) => {
      if (input.receiptFile) {
        const fileError = validateReceiptFile(input.receiptFile);
        if (fileError) throw new Error(fileError);
      }

      const supabase = getSupabase();
      const { data: expense, error } = await supabase.rpc("create_family_expense", {
        p_season_id: seasonId!,
        p_description: input.description.trim(),
        p_amount_cents: input.amountCents,
        p_category_id: input.categoryId,
        p_payer_family_id: input.payerFamilyId,
        p_purchased_at: input.purchasedAt,
        p_notes: input.notes?.trim() ? input.notes.trim() : null,
        p_split_group_id: input.splitGroupId,
      });

      if (error) throw new Error(error.message);
      if (!expense) throw new Error("A despesa não foi gravada.");

      let receiptWarning: string | null = null;
      if (input.receiptFile) {
        try {
          await uploadAndAttachReceipt({
            familyId: input.payerFamilyId,
            expenseId: expense.id,
            file: input.receiptFile,
          });
        } catch (cause) {
          receiptWarning =
            cause instanceof Error ? cause.message : "Não foi possível enviar o comprovante.";
        }
      }

      return { expense, receiptWarning };
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["season-expenses", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-family-balances", seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", seasonId],
        }),
      ]);
    },
  });
}

export function useUpdateExpense(seasonId: string | undefined, expenseId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SaveExpenseInput): Promise<ExpenseRow> => {
      const { data, error } = await getSupabase().rpc("update_family_expense", {
        p_expense_id: expenseId!,
        p_description: input.description.trim(),
        p_amount_cents: input.amountCents,
        p_category_id: input.categoryId,
        p_payer_family_id: input.payerFamilyId,
        p_purchased_at: input.purchasedAt,
        p_notes: input.notes?.trim() ? input.notes.trim() : null,
        p_split_group_id: input.splitGroupId,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("A despesa não foi atualizada.");
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["season-expenses", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["expense-detail", expenseId] }),
        queryClient.invalidateQueries({ queryKey: ["season-family-balances", seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", seasonId],
        }),
      ]);
    },
  });
}

export function useCancelExpense(seasonId: string | undefined, expenseId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (): Promise<ExpenseRow> => {
      const { data, error } = await getSupabase().rpc("cancel_expense", {
        p_expense_id: expenseId!,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("Não foi possível cancelar a despesa.");
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["season-expenses", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["expense-detail", expenseId] }),
        queryClient.invalidateQueries({ queryKey: ["season-family-balances", seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", seasonId],
        }),
      ]);
    },
  });
}

export function useAttachReceipt(
  seasonId: string | undefined,
  familyId: string | undefined,
  expenseId: string | undefined,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (file: File): Promise<ExpenseReceiptRow> => {
      return uploadAndAttachReceipt({
        familyId: familyId!,
        expenseId: expenseId!,
        file,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["expense-detail", expenseId] }),
        queryClient.invalidateQueries({ queryKey: ["season-expenses", seasonId] }),
      ]);
    },
  });
}

export function useDeleteReceipt(seasonId: string | undefined, expenseId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (receiptId: string): Promise<void> => {
      const supabase = getSupabase();
      const { data: storagePath, error } = await supabase.rpc("delete_expense_receipt", {
        p_receipt_id: receiptId,
      });

      if (error) throw new Error(error.message);
      if (storagePath) {
        // Storage DELETE exige admin na policy 0008; se um membro criador remover o vínculo,
        // o metadado já foi removido com segurança e ignoramos eventual recusa do bucket.
        await supabase.storage.from("receipts").remove([storagePath]).catch(() => undefined);
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["expense-detail", expenseId] }),
        queryClient.invalidateQueries({ queryKey: ["season-expenses", seasonId] }),
      ]);
    },
  });
}
