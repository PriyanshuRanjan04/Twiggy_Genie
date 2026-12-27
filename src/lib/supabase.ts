import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | undefined;
let serverClient: SupabaseClient | undefined;

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Browser/client-side Supabase client (uses public URL and anon key).
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (!browserClient) {
    const url = getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
    const anonKey = getRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    browserClient = createClient(url, anonKey);
  }
  return browserClient;
}

/**
 * Server-side Supabase admin client (uses service role key; never expose to the browser).
 */
export function getSupabaseServerClient(): SupabaseClient {
  if (!serverClient) {
    const url = getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
    const serviceRoleKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    serverClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return serverClient;
}

/**
 * Ephemeral anon-key Supabase client for server-side password auth flows
 * without mutating session state on the admin client.
 */
export function createSupabaseAuthClient(): SupabaseClient {
  const url = getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = getRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
