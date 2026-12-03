import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  FamilyBalanceRow,
  FamilyTransferSuggestionRow,
  SettlementRow,
  SettlementStatus,
} from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/auth-context";

/** Saldos oficiais por família, calculados no banco (centavos inteiros). */
export function useSeasonFamilyBalances(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-family-balances", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<FamilyBalanceRow[]> => {
      const { data, error } = await getSupabase().rpc("season_family_balances", {
        p_season_id: seasonId!,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    retry: false,
  });
}

export type SeasonExpenseTotals = {
  totalCents: number;
  expenseCount: number;
};

/** Total gasto da temporada (despesas ativas), sem carregar partes nem comprovantes. */
export function useSeasonExpenseTotals(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-expense-totals", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<SeasonExpenseTotals> => {
      const { data, error } = await getSupabase()
        .from("expenses")
        .select("amount_cents, status")
        .eq("season_id", seasonId!);

      if (error) throw new Error(error.message);

      const active = (data ?? []).filter((expense) => expense.status === "active");
      return {
        totalCents: active.reduce((sum, expense) => sum + Number(expense.amount_cents), 0),
        expenseCount: active.length,
      };
    },
  });
}

export function useSeasonSettlements(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-settlements", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<SettlementRow[]> => {
      const { data, error } = await getSupabase()
        .from("settlements")
        .select("*")
        .eq("season_id", seasonId!)
        .order("created_at", { ascending: false });

      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export function useSeasonFamilySettlementSuggestions(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-family-settlement-suggestions", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<FamilyTransferSuggestionRow[]> => {
      const { data, error } = await getSupabase().rpc(
        "season_family_settlement_suggestions",
        { p_season_id: seasonId! },
      );
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    retry: false,
  });
}

export type CreateSettlementInput = {
  payerFamilyId: string;
  receiverFamilyId: string;
  amountCents: number;
};

export function useCreateSettlement(seasonId: string | undefined) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: CreateSettlementInput): Promise<SettlementRow> => {
      const { data, error } = await getSupabase()
        .from("settlements")
        .insert({
          season_id: seasonId!,
          payer_family_id: input.payerFamilyId,
          receiver_family_id: input.receiverFamilyId,
          amount_cents: input.amountCents,
          status: "pending",
          created_by: user!.id,
        })
        .select("*")
        .single();

      if (error) throw new Error(error.message);
      if (!data) throw new Error("O acerto não foi registrado.");
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["season-settlements", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-family-balances", seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", seasonId],
        }),
        queryClient.invalidateQueries({ queryKey: ["season-expense-totals", seasonId] }),
      ]);
    },
  });
}

export function useUpdateSettlementStatus(seasonId: string | undefined) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: {
      settlementId: string;
      status: SettlementStatus;
    }): Promise<SettlementRow> => {
      const patch: {
        status: SettlementStatus;
        confirmed_by?: string;
        confirmed_at?: string;
      } = { status: input.status };

      if (input.status === "confirmed") {
        patch.confirmed_by = user?.id;
        patch.confirmed_at = new Date().toISOString();
      }

      const { data, error } = await getSupabase()
        .from("settlements")
        .update(patch)
        .eq("id", input.settlementId)
        .select("*")
        .single();

      if (error) throw new Error(error.message);
      if (!data) throw new Error("O acerto não foi atualizado.");
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["season-settlements", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-family-balances", seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", seasonId],
        }),
        queryClient.invalidateQueries({ queryKey: ["season-expense-totals", seasonId] }),
      ]);
    },
  });
}
