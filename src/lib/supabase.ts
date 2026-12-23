import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../database.types";

export type TwwSupabaseClient = SupabaseClient<Database>;

let cachedClient: { url: string; key: string; client: TwwSupabaseClient } | undefined;

export function createTwwSupabaseClient(): TwwSupabaseClient | null {
  const config = window.TWW_CONFIG;
  const url = config?.supabaseUrl?.trim() || import.meta.env?.VITE_SUPABASE_URL?.trim();
  const anonKey = config?.supabaseAnonKey?.trim()
    || import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !anonKey) return null;
  if (cachedClient?.url === url && cachedClient.key === anonKey) return cachedClient.client;

  const client = createClient<Database>(url, anonKey, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedClient = { url, key: anonKey, client };
  return client;
}
