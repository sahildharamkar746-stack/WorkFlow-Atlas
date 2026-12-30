import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceEvent } from "@/types/evidence";

export type EvidenceRow = {
  id: string;
  persona: EvidenceEvent["persona"];
  event_type: EvidenceEvent["eventType"];
  title: string;
  description: string;
  timestamp: string;
  duration_minutes: number;
  source: EvidenceEvent["source"];
  evidence_reference: string;
};

export type Database = {
  public: {
    Tables: {
      evidence_events: {
        Row: EvidenceRow;
        Insert: Omit<EvidenceRow, "id"> & { id?: string };
        Update: Partial<EvidenceRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

let client: SupabaseClient<Database> | undefined;

export function getSupabaseClient(): SupabaseClient<Database> {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Supabase environment variables are missing");
    client = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}

/**
 * Creates a user-scoped Supabase client using SUPABASE_ANON_KEY + user Bearer JWT
 * so PostgreSQL F01 RLS policies are enforced on client-facing SELECT queries.
 */
export function createUserScopedSupabaseClient(
  accessToken: string,
  env: Record<string, string | undefined> = process.env,
): SupabaseClient<Database> {
  const url = env.SUPABASE_URL?.trim();
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    throw new Error("Supabase user-scoped environment variables are missing");
  }
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
