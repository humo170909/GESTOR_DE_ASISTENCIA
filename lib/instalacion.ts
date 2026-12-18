import "server-only";
import { admin } from "@/lib/supabase/admin";

// /instalacion es una página pública: una vez comprobado que ya existe al menos un usuario, se recuerda en memoria
// y deja de consultar la base de datos en cada visita (evita que visitas anónimas generen consultas).
let confirmado = false;

export async function contarPerfiles(): Promise<{ count: number | null; error: boolean }> {
  if (confirmado) return { count: 1, error: false };
  const { count, error } = await admin().from("perfiles").select("id", { head: true, count: "exact" });
  if (!error && (count ?? 0) > 0) confirmado = true;
  return { count: count ?? null, error: !!error };
}
