import type { EstadoDia } from "@/lib/asistencia/puntualidad";

export const ESTADOS: Record<EstadoDia, { texto: string; tono?: "ok" | "warn" | "bad" | "info" | "primary" }> = {
  puntual: { texto: "Puntual", tono: "ok" },
  tardanza: { texto: "Tardanza", tono: "warn" },
  falta: { texto: "Falta", tono: "bad" },
  salida_anticipada: { texto: "Salida anticipada", tono: "warn" },
  descanso: { texto: "Descanso" },
  permiso: { texto: "Permiso aprobado", tono: "info" },
  vacaciones: { texto: "Vacaciones", tono: "info" },
  justificacion: { texto: "Justificación administrativa", tono: "info" },
  sin_horario: { texto: "Sin horario configurado", tono: "primary" },
  sin_evaluar: { texto: "Asistió (sin evaluar)" },
  pendiente: { texto: "Pendiente de registro" },
  falta_no_computada: { texto: "Falta anotada (no computada)" },
};
