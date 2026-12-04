import type { Session, User } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ProfileRow } from "@/lib/database.types";
import { phoneToAuthEmail, userContactLabel } from "@/lib/phone";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { authErrorMessage } from "./auth-errors";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextValue = {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  configured: boolean;
  error: string | null;
  signIn: (phone: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function fallbackName(user: User): string {
  const metadataName = user.user_metadata?.name;
  if (typeof metadataName === "string" && metadataName.trim()) return metadataName.trim();
  const contact = userContactLabel(user);
  if (contact && !contact.startsWith("(") && !contact.startsWith("+")) {
    return contact.split("@")[0] ?? "Membro";
  }
  return "Membro";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isSupabaseConfigured ? "loading" : "unauthenticated");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async (user: User | null) => {
    if (!user) {
      setProfile(null);
      return;
    }

    const supabase = getSupabase();
    const { data, error: profileError } = await supabase
      .from("profiles")
      .select("id, name, avatar_url, created_at, updated_at")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      setError(profileError.message);
      return;
    }

    if (data) {
      setProfile(data);
      return;
    }

    // O trigger `handle_new_user` cria o perfil no cadastro. Este fallback cobre
    // usuários criados antes da migration ou via painel do Supabase.
    const { data: created, error: insertError } = await supabase
      .from("profiles")
      .insert({ id: user.id, name: fallbackName(user) })
      .select("id, name, avatar_url, created_at, updated_at")
      .single();

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setProfile(created);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const supabase = getSupabase();
    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        setStatus(data.session ? "authenticated" : "unauthenticated");
        await loadProfile(data.session?.user ?? null);
      })
      .catch((cause: unknown) => {
        if (!mounted) return;
        setError(authErrorMessage(cause));
        setStatus("unauthenticated");
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setStatus(nextSession ? "authenticated" : "unauthenticated");
      void loadProfile(nextSession?.user ?? null);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (phone: string, password: string) => {
    setError(null);
    const email = phoneToAuthEmail(phone);
    if (!email) {
      const message = "Informe um celular válido com DDD.";
      setError(message);
      throw new Error(message);
    }

    const { error: signInError } = await getSupabase().auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) {
      const message = authErrorMessage(signInError);
      setError(message);
      throw new Error(message);
    }
  }, []);

  const signOut = useCallback(async () => {
    const supabase = getSupabase();
    const { error: signOutError } = await supabase.auth.signOut();

    // Sessão já revogada no servidor (ex.: logout em outro dispositivo) devolve
    // erro, mas o token local precisa sair de qualquer forma para o usuário
    // conseguir entrar de novo.
    if (signOutError) {
      await supabase.auth.signOut({ scope: "local" });
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile(session?.user ?? null);
  }, [loadProfile, session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      profile,
      configured: isSupabaseConfigured,
      error,
      signIn,
      signOut,
      refreshProfile,
    }),
    [error, profile, refreshProfile, session, signIn, signOut, status],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth deve ser usado dentro de <AuthProvider>.");
  return context;
}
