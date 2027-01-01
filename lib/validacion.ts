// Validaciones compartidas por acciones y rutas del servidor.
import { z } from "zod";

/** "2026-02-31" no es una fecha: además del formato se comprueba el calendario. */
export function esFecha(v: string | null | undefined): v is string {
  if (!v || !/^20\d{2}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export const esMes = (v: string | null | undefined): v is string => !!v && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);

export const UUID = z.uuid("Identificador no válido.");
export const FECHA = z.string().refine(esFecha, "Fecha no válida.");
export const HORA = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida (HH:MM).");
