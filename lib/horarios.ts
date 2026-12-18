// Cálculo de horarios por colaborador (puro, sin dependencias de servidor: lo usan páginas y formularios).
// Debe mantenerse equivalente a la función SQL horario_efectivo()/_laborable().
import { horaAMinutos, isoDiaSemana } from "@/lib/time";

export type VersionHorario = {
  id: string;
  colaborador_id: string;
  vigente_desde: string;
  solo_fecha: boolean;
  es_descanso: boolean;
  hora_entrada: string | null;
  hora_salida: string | null;
  descanso_inicio: string | null;
  descanso_fin: string | null;
  dias_laborables: number[] | null;
  motivo: string | null;
  creado_por: string | null;
  creado_en: string;
};

export type HorarioDia =
  | { estado: "pendiente" } // sin horario configurado
  | { estado: "descanso"; version: VersionHorario } // descanso (excepción o fuera de los días laborables)
  | { estado: "laborable"; version: VersionHorario; entrada: string; salida: string; descansoInicio: string | null; descansoFin: string | null };

export const PENDIENTE = "Horario pendiente de configuración";
export const DIAS_CORTOS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");

/** Versión aplicable a una fecha: la excepción de ese día primero; si no, la regular más reciente. */
export function versionEfectiva(versiones: VersionHorario[], fecha: string): VersionHorario | null {
  const candidatas = versiones.filter((v) => (v.solo_fecha ? v.vigente_desde === fecha : v.vigente_desde <= fecha));
  candidatas.sort(
    (a, b) =>
      Number(b.solo_fecha) - Number(a.solo_fecha) ||
      b.vigente_desde.localeCompare(a.vigente_desde) ||
      b.creado_en.localeCompare(a.creado_en),
  );
  return candidatas[0] ?? null;
}

export function horarioDelDia(versiones: VersionHorario[], fecha: string): HorarioDia {
  const v = versionEfectiva(versiones, fecha);
  if (!v) return { estado: "pendiente" };
  if (v.es_descanso) return { estado: "descanso", version: v };
  if (!v.solo_fecha && !(v.dias_laborables ?? []).includes(isoDiaSemana(fecha))) return { estado: "descanso", version: v };
  return {
    estado: "laborable",
    version: v,
    entrada: hhmm(v.hora_entrada),
    salida: hhmm(v.hora_salida),
    descansoInicio: v.descanso_inicio ? hhmm(v.descanso_inicio) : null,
    descansoFin: v.descanso_fin ? hhmm(v.descanso_fin) : null,
  };
}

/** Texto legible del horario de un día. */
export function textoHorario(h: HorarioDia): string {
  if (h.estado === "pendiente") return PENDIENTE;
  if (h.estado === "descanso") return "Descanso";
  const pausa = h.descansoInicio && h.descansoFin ? ` (descanso ${h.descansoInicio}–${h.descansoFin})` : "";
  return `${h.entrada}–${h.salida}${pausa}`;
}

export function textoDias(dias: number[] | null): string {
  return (dias ?? []).slice().sort().map((d) => DIAS_CORTOS[d - 1]).join(", ");
}

/**
 * Minutos de tardanza luego de aplicar la tolerancia. Ej.: programada 08:00, tolerancia 5, ingreso 08:17 → 12.
 * Devuelve null si no se puede evaluar (sin horario o sin tolerancia configurada).
 */
export function minutosTardanza(programada: string | null, tolerancia: number | null, realMin: number): number | null {
  if (!programada || tolerancia === null) return null;
  return Math.max(0, realMin - (horaAMinutos(programada) + tolerancia));
}
