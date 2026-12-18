import "server-only";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { AppError } from "@/lib/auth/dal";

export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Dato de un solo uso para mostrar (ej. código de vinculación). */
  codigo?: string;
  /** Datos adicionales para la interfaz (p. ej. tardanza que requiere justificación). */
  extra?: Record<string, string | number>;
};

/** Ejecuta una acción convirtiendo errores en un estado seguro para el formulario. */
export async function ejecutar(fn: () => Promise<ActionState | void>): Promise<ActionState> {
  try {
    const r = await fn();
    return r ?? { ok: true };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos no válidos." };
    console.error("[accion]", e instanceof Error ? e.message : e);
    return { ok: false, error: "Ocurrió un error inesperado. Inténtalo nuevamente." };
  }
}

/**
 * Convierte un error de Supabase en AppError. Solo se muestran al usuario los mensajes que escribimos nosotros en las
 * funciones SQL (RAISE EXCEPTION → código P0001) y algunos códigos conocidos; cualquier otro error de la base
 * (nombres de tablas, restricciones, permisos) se registra en el servidor y se reemplaza por un mensaje genérico.
 */
export function chequear(error: { code?: string; message: string } | null, contexto = "operación") {
  if (!error) return;
  if (error.code === "23505") throw new AppError("Ya existe un registro con esos datos.");
  if (error.code === "23503") throw new AppError("El registro está relacionado con otros datos.");
  if (error.code === "23514") throw new AppError("Alguno de los valores no es válido.");
  if (error.code === "P0001" && error.message.length < 200) throw new AppError(error.message);
  console.error(`[db:${contexto}]`, error.code);
  throw new AppError(`No se pudo completar la ${contexto}. Inténtalo de nuevo o contacta al administrador.`);
}

export function texto(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
}
