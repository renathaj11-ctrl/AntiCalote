import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SeasonSplitGroupRow } from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";

/** Subgasto em edição no formulário da temporada. */
export type SplitGroupDraft = {
  id?: string;
  name: string;
  familyIds: string[];
};

/** Subgastos (grupos de rateio parcial) de uma temporada. */
export function useSeasonSplitGroups(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-split-groups", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<SeasonSplitGroupRow[]> => {
      const { data, error } = await getSupabase().rpc("season_split_groups_overview", {
        p_season_id: seasonId!,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    retry: false,
  });
}

/** Cria, renomeia, altera as famílias e remove subgastos em uma só chamada. */
export function useSyncSeasonSplitGroups() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      seasonId: string;
      groups: SplitGroupDraft[];
    }): Promise<string[]> => {
      const { data, error } = await getSupabase().rpc("sync_season_split_groups", {
        p_season_id: input.seasonId,
        p_groups: input.groups.map((group) => ({
          id: group.id ?? null,
          name: group.name,
          family_ids: group.familyIds,
        })),
      });

      if (error) throw new Error(error.message);
      return data ?? [];
    },
    onSuccess: async (deletedPaths, variables) => {
      if (deletedPaths.length > 0) {
        // A exclusão no banco já aconteceu; se o bucket recusar (ex.: comprovante
        // de outra família), o metadado não volta e o arquivo fica órfão.
        await getSupabase()
          .storage.from("receipts")
          .remove(deletedPaths)
          .catch(() => undefined);
      }

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["season-split-groups", variables.seasonId],
        }),
        queryClient.invalidateQueries({ queryKey: ["season-expenses", variables.seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-balances", variables.seasonId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", variables.seasonId],
        }),
      ]);
    },
  });
}
