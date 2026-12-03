import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FamilyMemberRow, FamilyRow, SeasonRow, UserRole } from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/auth-context";

export type FamilyContext = {
  membership: FamilyMemberRow;
  family: FamilyRow;
  members: Array<FamilyMemberRow & { name: string; avatar_url: string | null }>;
  /** Dono da família (admin) ou integrante com papel admin. */
  isAdmin: boolean;
  /** Representante ativo da família (não é o dono). */
  isRepresentative: boolean;
  /** Admin ou representante: pode cadastrar/vincular membros. */
  canManageMembers: boolean;
  role: UserRole;
  roleLabel: string;
};

/**
 * Contexto da família do usuário.
 *
 * O MVP usa a primeira família ativa. A modelagem já suporta várias famílias
 * (family_members é N:N), então a troca de família entra sem migration.
 */
export function useFamilyContext() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["family-context", user?.id],
    enabled: Boolean(user?.id),
    staleTime: 30_000,
    queryFn: async (): Promise<FamilyContext | null> => {
      const supabase = getSupabase();

      const { data: memberships, error: membershipError } = await supabase
        .from("family_members")
        .select("id, family_id, user_id, role, status, joined_at")
        .eq("user_id", user!.id)
        .eq("status", "active")
        .order("joined_at", { ascending: true })
        .limit(1);

      if (membershipError) throw new Error(membershipError.message);

      const membership = memberships?.[0];
      if (!membership) return null;

      const { data: family, error: familyError } = await supabase
        .from("families")
        .select("id, name, owner_id, created_at, updated_at")
        .eq("id", membership.family_id)
        .single();

      if (familyError) throw new Error(familyError.message);

      const { data: memberRows, error: membersError } = await supabase
        .from("family_members")
        .select("id, family_id, user_id, role, status, joined_at")
        .eq("family_id", membership.family_id)
        .eq("status", "active")
        .order("joined_at", { ascending: true });

      if (membersError) throw new Error(membersError.message);

      const userIds = (memberRows ?? []).map((member) => member.user_id);
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, name, avatar_url")
        .in("id", userIds);

      if (profilesError) throw new Error(profilesError.message);

      const nameById = new Map((profiles ?? []).map((profile) => [profile.id, profile.name]));
      const avatarById = new Map(
        (profiles ?? []).map((profile) => [profile.id, profile.avatar_url]),
      );

      const isAdmin = membership.role === "admin" || family.owner_id === membership.user_id;
      const isRepresentative = !isAdmin && membership.role === "representative";
      const roleLabel = isAdmin ? "Administrador" : isRepresentative ? "Representante" : "Membro";

      return {
        membership,
        family,
        isAdmin,
        isRepresentative,
        canManageMembers: isAdmin || isRepresentative,
        role: membership.role,
        roleLabel,
        members: (memberRows ?? []).map((member) => ({
          ...member,
          name: nameById.get(member.user_id) ?? "Membro",
          avatar_url: avatarById.get(member.user_id) ?? null,
        })),
      };
    },
  });
}

export function useSeasons(familyId: string | undefined) {
  return useQuery({
    queryKey: ["seasons", familyId],
    enabled: Boolean(familyId),
    queryFn: async (): Promise<SeasonRow[]> => {
      // A RLS já limita às temporadas das famílias do usuário; aqui entram as
      // temporadas compartilhadas em que a família dele participa.
      const { data, error } = await getSupabase()
        .from("seasons")
        .select("*")
        .order("start_date", { ascending: false });

      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/** Cria a primeira família do usuário (onboarding). Admin/participante é atribuído automaticamente. */
export function useCreateFamily() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (name: string): Promise<FamilyRow> => {
      const { data, error } = await getSupabase().rpc("create_family", { p_name: name.trim() });
      if (error) throw new Error(error.message);
      if (!data) throw new Error("A família não foi criada.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["family-context", user?.id] });
      await queryClient.invalidateQueries({ queryKey: ["managed-families", user?.id] });
      await queryClient.invalidateQueries({ queryKey: ["family-directory"] });
    },
  });
}

/**
 * Cria uma família para o organizador cadastrar representante/membros.
 *
 * Diferente de `create_family`, o chamador NÃO entra como membro: continua
 * administrando pelo `owner_id`, mas não participa do rateio nem dos saldos.
 */
export function useCreateManagedFamily() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (name: string): Promise<FamilyRow> => {
      const { data, error } = await getSupabase().rpc("create_managed_family", {
        p_name: name.trim(),
      });
      if (error) throw new Error(error.message);
      if (!data) throw new Error("A família não foi criada.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["managed-families", user?.id] });
      await queryClient.invalidateQueries({ queryKey: ["family-directory"] });
    },
  });
}
