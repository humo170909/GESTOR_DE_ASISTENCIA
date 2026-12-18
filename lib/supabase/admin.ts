import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { valor } from "@/lib/config/store";

let cliente: { clave: string; sb: SupabaseClient } | null = null;

export function supabaseConfigurado(): boolean {
  return Boolean(valor("SUPABASE_URL") && valor("SUPABASE_ANON_KEY") && valor("SUPABASE_SERVICE_ROLE_KEY"));
}

/**
 * Cliente con service role: bypassa RLS. SOLO servidor. Toda llamada a este cliente
 * debe ir precedida de una verificación de rol (ver lib/auth/dal.ts).
 */
export function admin(): SupabaseClient {
  const url = valor("SUPABASE_URL");
  const key = valor("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase no está configurado.");
  const clave = `${url}|${key}`;
  if (!cliente || cliente.clave !== clave) {
    cliente = { clave, sb: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) };
  }
  return cliente.sb;
}
