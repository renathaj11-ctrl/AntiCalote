import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CategoryRow,
  FamilyMemberRow,
  MemberStatus,
  UserRole,
} from "@/lib/database.types";
import { env } from "@/lib/env";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/auth-context";

export type FamilyMemberWithProfile = FamilyMemberRow & {
  name: string;
  avatarUrl: string | null;
};

/** Família em que o usuário pode cadastrar/gerenciar membros. */
export type ManagedFamily = {
  id: string;
  name: string;
  ownerId: string;
  role: "admin" | "representative";
  /** Tem vínculo ativo em `family_members` e entra no rateio/saldos. */
  isParticipant: boolean;
};

/**
 * Famílias em que o usuário é administrador ou representante ativo.
 *
 * O organizador administra pelo `families.owner_id` e pode não ter vínculo em
 * `family_members`; por isso a consulta combina as duas origens. Alimenta o
 * seletor da tela Família e o cadastro de membros.
 */
export function useManagedFamilies() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["managed-families", user?.id],
    enabled: Boolean(user?.id),
    queryFn: async (): Promise<ManagedFamily[]> => {
      const supabase = getSupabase();

      const { data: memberships, error } = await supabase
        .from("family_members")
        .select("family_id, role, joined_at")
        .eq("user_id", user!.id)
        .eq("status", "active")
        .in("role", ["admin", "representative"])
        .order("joined_at", { ascending: true });

      if (error) throw new Error(error.message);

      const membershipByFamily = new Map(
        (memberships ?? []).map((row) => [row.family_id, row]),
      );
      const membershipIds = [...membershipByFamily.keys()];

      let familiesQuery = supabase
        .from("families")
        .select("id, name, owner_id")
        .order("name");

      familiesQuery = membershipIds.length
        ? familiesQuery.or(`owner_id.eq.${user!.id},id.in.(${membershipIds.join(",")})`)
        : familiesQuery.eq("owner_id", user!.id);

      const { data: families, error: familiesError } = await familiesQuery;
      if (familiesError) throw new Error(familiesError.message);

      return (families ?? [])
        .map((row): ManagedFamily => {
          const membership = membershipByFamily.get(row.id);
          return {
            id: row.id,
            name: row.name,
            ownerId: row.owner_id,
            role:
              row.owner_id === user!.id
                ? "admin"
                : membership?.role === "representative"
                  ? "representative"
                  : "admin",
            isParticipant: Boolean(membership),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    },
  });
}

/** Todos os vínculos da família, inclusive removidos (histórico administrativo). */
export function useFamilyMembers(familyId: string | undefined) {
  return useQuery({
    queryKey: ["family-members", familyId],
    enabled: Boolean(familyId),
    queryFn: async (): Promise<FamilyMemberWithProfile[]> => {
      const supabase = getSupabase();

      const { data: members, error } = await supabase
        .from("family_members")
        .select("*")
        .eq("family_id", familyId!)
        .order("joined_at", { ascending: true });

      if (error) throw new Error(error.message);
      if (!members || members.length === 0) return [];

      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, name, avatar_url")
        .in(
          "id",
          members.map((member) => member.user_id),
        );

      if (profilesError) throw new Error(profilesError.message);

      const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

      return members.map((member) => ({
        ...member,
        name: profileById.get(member.user_id)?.name ?? "Membro",
        avatarUrl: profileById.get(member.user_id)?.avatar_url ?? null,
      }));
    },
  });
}

export function useUpdateFamilyMember(familyId: string | undefined) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: {
      memberId: string;
      role?: UserRole;
      status?: MemberStatus;
    }): Promise<void> => {
      const patch: { role?: UserRole; status?: MemberStatus } = {};
      if (input.role) patch.role = input.role;
      if (input.status) patch.status = input.status;

      const { error } = await getSupabase()
        .from("family_members")
        .update(patch)
        .eq("id", input.memberId);

      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["family-members", familyId] });
      await queryClient.invalidateQueries({ queryKey: ["family-context", user?.id] });
      await queryClient.invalidateQueries({ queryKey: ["managed-families", user?.id] });
    },
  });
}

export function useAddFamilyMemberByPhone(familyId: string | undefined) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: { phone: string; name: string }): Promise<string> => {
      const { data, error } = await getSupabase().rpc("add_family_member_by_phone", {
        p_family_id: familyId!,
        p_phone: input.phone,
        p_name: input.name.trim(),
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error("Não foi possível vincular o membro.");
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["family-members", familyId] });
      await queryClient.invalidateQueries({ queryKey: ["family-context", user?.id] });
      await queryClient.invalidateQueries({ queryKey: ["managed-families", user?.id] });
    },
  });
}

/** Extrai o código estável (`FORBIDDEN`, `WEAK_PASSWORD`, …) do corpo da Edge Function. */
async function readFunctionError(error: unknown): Promise<string> {
  const context = (error as { context?: Response }).context;
  if (context) {
    try {
      const body = (await context.json()) as { error?: unknown; message?: unknown };
      if (typeof body.error === "string" && body.error) return body.error;
      if (typeof body.message === "string" && body.message) return body.message;
    } catch {
      // resposta sem JSON: usa a mensagem do SDK
    }
  }
  return error instanceof Error ? error.message : "MEMBER_CREATE_FAILED";
}

/**
 * Cria a conta (ou reaproveita a existente) e vincula o integrante à família.
 * A Edge Function valida se o usuário logado é admin ou representante.
 */
export function useCreateFamilyMember(familyId: string | undefined) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: {
      name: string;
      phone: string;
      password: string;
      role: "member" | "representative";
    }): Promise<{ userId: string; memberId: string; created: boolean }> => {
      const supabase = getSupabase();

      // Sessão pode estar morta no servidor (logout em outro dispositivo, sessão
      // revogada): o token continua legível no navegador, mas o Supabase recusa.
      // Sem esta checagem o usuário recebe "sem permissão" em vez de "entre novamente".
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        await supabase.auth.signOut().catch(() => undefined);
        throw new Error("NOT_AUTHENTICATED");
      }

      const { data, error } = await supabase.functions.invoke(env.createMemberFunction, {
        body: { familyId, ...input },
      });

      if (error) throw new Error(await readFunctionError(error));

      const body = data as { ok?: boolean; error?: unknown } | null;
      if (!body || body.ok !== true) {
        throw new Error(typeof body?.error === "string" ? body.error : "MEMBER_CREATE_FAILED");
      }

      return body as { userId: string; memberId: string; created: boolean };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["family-members", familyId] });
      await queryClient.invalidateQueries({ queryKey: ["family-context", user?.id] });
      await queryClient.invalidateQueries({ queryKey: ["managed-families", user?.id] });
    },
  });
}

export function useCategories(familyId: string | undefined) {
  return useQuery({
    queryKey: ["categories", familyId],
    enabled: Boolean(familyId),
    queryFn: async (): Promise<CategoryRow[]> => {
      const { data, error } = await getSupabase()
        .from("categories")
        .select("*")
        .or(`family_id.is.null,family_id.eq.${familyId}`)
        .order("name");

      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export function useCreateCategory(familyId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (name: string): Promise<void> => {
      const { error } = await getSupabase()
        .from("categories")
        .insert({ family_id: familyId!, name: name.trim(), icon: "tag" });

      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories", familyId] });
    },
  });
}

export function useToggleCategory(familyId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { id: string; isActive: boolean }): Promise<void> => {
      const { error } = await getSupabase()
        .from("categories")
        .update({ is_active: input.isActive })
        .eq("id", input.id);

      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories", familyId] });
    },
  });
}
