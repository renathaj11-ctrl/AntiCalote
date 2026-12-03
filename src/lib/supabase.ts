import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { env, envError } from "./env";

export type AppSupabaseClient = SupabaseClient<Database>;

let client: AppSupabaseClient | null = null;

/**
 * Cliente Supabase único (singleton).
 * Retorna `null` quando o ambiente não está configurado, permitindo que a UI
 * mostre instruções claras em vez de quebrar em tempo de execução.
 */
export function getSupabase(): AppSupabaseClient {
  if (!env.isConfigured || !env.supabaseUrl || !env.supabaseAnonKey) {
    throw new Error(envError ?? "Supabase não configurado.");
  }

  client ??= createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return client;
}

/** `true` quando as variáveis públicas do Supabase estão presentes. */
export const isSupabaseConfigured = env.isConfigured;
