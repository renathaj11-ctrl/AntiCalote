import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  FamilyDirectoryRow,
  SeasonFamilyOverviewRow,
  SeasonRow,
  SeasonStatus,
} from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";

export function useSeason(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<SeasonRow> => {
      const { data, error } = await getSupabase()
        .from("seasons")
        .select("*")
        .eq("id", seasonId!)
        .single();

      if (error) throw new Error(error.message);
      return data;
    },
    retry: false,
  });
}

/** Famílias que participam da temporada, com contagem de membros e representante. */
export function useSeasonFamilies(seasonId: string | undefined) {
  return useQuery({
    queryKey: ["season-families", seasonId],
    enabled: Boolean(seasonId),
    queryFn: async (): Promise<SeasonFamilyOverviewRow[]> => {
      const { data, error } = await getSupabase().rpc("season_families_overview", {
        p_season_id: seasonId!,
      });

      if (error) throw new Error(error.message);
      return data ?? [];
    },
    retry: false,
  });
}

/** Todas as famílias cadastradas, para escolher quem participa da temporada. */
export function useFamilyDirectory() {
  return useQuery({
    queryKey: ["family-directory"],
    queryFn: async (): Promise<FamilyDirectoryRow[]> => {
      const { data, error } = await getSupabase().rpc("list_family_directory");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    retry: false,
  });
}

export type SeasonInput = {
  name: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
  status: SeasonStatus;
  familyIds: string[];
};

export function useCreateSeason() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SeasonInput): Promise<SeasonRow> => {
      const { data, error } = await getSupabase().rpc("create_season_with_families", {
        p_name: input.name,
        p_description: input.description,
        p_start_date: input.startDate,
        p_end_date: input.endDate,
        p_status: input.status,
        p_family_ids: input.familyIds,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("A temporada não foi criada.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["seasons"] });
    },
  });
}

export function useUpdateSeason(seasonId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SeasonInput): Promise<SeasonRow> => {
      const { data, error } = await getSupabase().rpc("update_season_with_families", {
        p_season_id: seasonId!,
        p_name: input.name,
        p_description: input.description,
        p_start_date: input.startDate,
        p_end_date: input.endDate,
        p_status: input.status,
        p_family_ids: input.familyIds,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("A temporada não foi atualizada.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["season", seasonId] });
      await queryClient.invalidateQueries({ queryKey: ["season-families", seasonId] });
      await queryClient.invalidateQueries({ queryKey: ["seasons"] });
    },
  });
}

/** Exclusão definitiva da temporada (somente organizador/admin). */
export function useDeleteSeason(seasonId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (): Promise<string[]> => {
      const { data, error } = await getSupabase().rpc("delete_season", {
        p_season_id: seasonId!,
      });

      if (error) throw new Error(error.message);
      return data ?? [];
    },
    onSuccess: async (deletedPaths) => {
      if (deletedPaths.length > 0) {
        // Best-effort: o banco já apagou os metadados; o bucket pode recusar
        // comprovantes de outra família e o arquivo fica órfão.
        await getSupabase()
          .storage.from("receipts")
          .remove(deletedPaths)
          .catch(() => undefined);
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["seasons"] }),
        queryClient.invalidateQueries({ queryKey: ["season", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-families", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-split-groups", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-expenses", seasonId] }),
        queryClient.invalidateQueries({ queryKey: ["season-family-balances", seasonId] }),
        queryClient.invalidateQueries({
          queryKey: ["season-family-settlement-suggestions", seasonId],
        }),
      ]);
    },
  });
}

export function useSetSeasonFamilies(seasonId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (familyIds: string[]): Promise<number> => {
      const { data, error } = await getSupabase().rpc("set_season_families", {
        p_season_id: seasonId!,
        p_family_ids: familyIds,
      });

      if (error) throw new Error(error.message);
      return data ?? familyIds.length;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["season-families", seasonId] });
      await queryClient.invalidateQueries({ queryKey: ["season", seasonId] });
    },
  });
}
