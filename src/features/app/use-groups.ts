import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExpenseGroupRow } from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";

export type ExpenseGroupWithMembers = ExpenseGroupRow & {
  memberIds: string[];
};

export function useGroups(familyId: string | undefined) {
  return useQuery({
    queryKey: ["expense-groups", familyId],
    enabled: Boolean(familyId),
    queryFn: async (): Promise<ExpenseGroupWithMembers[]> => {
      const supabase = getSupabase();

      const { data: groups, error } = await supabase
        .from("expense_groups")
        .select("*")
        .eq("family_id", familyId!)
        .order("name");

      if (error) throw new Error(error.message);
      if (!groups || groups.length === 0) return [];

      const { data: members, error: membersError } = await supabase
        .from("expense_group_members")
        .select("group_id, family_member_id")
        .in(
          "group_id",
          groups.map((group) => group.id),
        );

      if (membersError) throw new Error(membersError.message);

      const memberIdsByGroup = new Map<string, string[]>();
      for (const row of members ?? []) {
        const current = memberIdsByGroup.get(row.group_id) ?? [];
        current.push(row.family_member_id);
        memberIdsByGroup.set(row.group_id, current);
      }

      return groups.map((group) => ({
        ...group,
        memberIds: memberIdsByGroup.get(group.id) ?? [],
      }));
    },
  });
}

export type GroupInput = {
  name: string;
  description: string | null;
  memberIds: string[];
};

export function useCreateGroup(familyId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: GroupInput): Promise<ExpenseGroupRow> => {
      const { data, error } = await getSupabase().rpc("create_expense_group", {
        p_family_id: familyId!,
        p_name: input.name,
        p_description: input.description,
        p_family_member_ids: input.memberIds,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("O grupo não foi criado.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["expense-groups", familyId] });
    },
  });
}

export function useUpdateGroup(familyId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: GroupInput & { id: string }): Promise<ExpenseGroupRow> => {
      const { data, error } = await getSupabase().rpc("update_expense_group", {
        p_group_id: input.id,
        p_name: input.name,
        p_description: input.description,
        p_family_member_ids: input.memberIds,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("O grupo não foi atualizado.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["expense-groups", familyId] });
    },
  });
}

export function useDeleteGroup(familyId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (groupId: string): Promise<void> => {
      const { error } = await getSupabase().from("expense_groups").delete().eq("id", groupId);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["expense-groups", familyId] });
    },
  });
}
