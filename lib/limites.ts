import "server-only";
import { admin } from "@/lib/supabase/admin";

// Límites de uso respaldados por la base de datos (migración 007): se comparten entre todas las instancias del servidor.
// `disponible=false` significa que la migración aún no está aplicada: quien llama decide el respaldo (nunca se rompe el sistema).
export type Limite = { permitido: boolean; reintentarSeg: number; disponible: boolean };

const SIN_MIGRACION = new Set(["PGRST202", "42883", "42P01", "PGRST205"]);
let avisado = false;
function faltaMigracion(code?: string) {
  if (!code || !SIN_MIGRACION.has(code)) return false;
  if (!avisado) {
    avisado = true;
    console.warn("[limites] migración 007 no aplicada: se usan límites de respaldo.");
  }
  return true;
}

/** Cuenta una acción y dice si se superó el máximo en la ventana. Cae en "permitido" si la base falla (disponibilidad). */
export async function limitar(clave: string, max: number, ventanaSeg: number): Promise<Limite> {
  const { data, error } = await admin().rpc("consumir_limite", { p_clave: clave, p_max: max, p_ventana_seg: ventanaSeg });
  if (error) {
    if (!faltaMigracion(error.code)) console.error("[limites] consumir_limite:", error.code);
    return { permitido: true, reintentarSeg: 0, disponible: false };
  }
  const f = Array.isArray(data) ? data[0] : data;
  return { permitido: !!f?.permitido, reintentarSeg: Number(f?.reintentar_seg ?? 0), disponible: true };
}

/** Segundos de bloqueo vigentes para una clave de fallos (null = límites no disponibles). */
export async function bloqueoRestante(clave: string): Promise<number | null> {
  const { data, error } = await admin().rpc("limite_bloqueo_restante", { p_clave: clave });
  if (error) {
    if (!faltaMigracion(error.code)) console.error("[limites] bloqueo:", error.code);
    return null;
  }
  return Number(data ?? 0);
}

/** Registra un fallo; devuelve el bloqueo resultante en segundos (null si no está disponible). */
export async function registrarFallo(clave: string, umbral: number, baseSeg: number, maxSeg: number, ventanaSeg: number): Promise<number | null> {
  const { data, error } = await admin().rpc("limite_registrar_fallo", { p_clave: clave, p_umbral: umbral, p_base_seg: baseSeg, p_max_seg: maxSeg, p_ventana_seg: ventanaSeg });
  if (error) {
    if (!faltaMigracion(error.code)) console.error("[limites] fallo:", error.code);
    return null;
  }
  return Number(data ?? 0);
}

export async function reiniciarFallos(clave: string): Promise<void> {
  await admin().rpc("limite_reiniciar", { p_clave: clave });
}

export function textoEspera(seg: number): string {
  if (seg < 90) return `${seg} segundos`;
  const m = Math.ceil(seg / 60);
  return m < 90 ? `${m} minutos` : `${Math.ceil(m / 60)} hora(s)`;
}
