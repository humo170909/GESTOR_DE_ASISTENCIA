// Evaluación de una marcación y preparación de un cambio manual (puro).
import { minutosTardanza, type HorarioDia } from "@/lib/horarios";
import { fmtHora, horaAMinutos } from "@/lib/time";
import type { RegistroAsistencia } from "@/lib/asistencia/puntualidad";

export type Evaluacion = {
  evaluacion: "puntual" | "tarde" | "sin_horario" | "sin_tolerancia";
  programadaEntrada: string | null;
  programadaSalida: string | null;
  minutos: number;
  tolerancia: number | null;
};

/** Compara la hora real con el horario programado aplicando la tolerancia. */
export function evaluarEntrada(h: HorarioDia, tolerancia: number | null, realMin: number): Evaluacion {
  if (h.estado !== "laborable") return { evaluacion: "sin_horario", programadaEntrada: null, programadaSalida: null, minutos: 0, tolerancia };
  const base = { programadaEntrada: h.entrada, programadaSalida: h.salida, tolerancia };
  const m = minutosTardanza(h.entrada, tolerancia, realMin);
  if (m === null) return { ...base, evaluacion: "sin_tolerancia", minutos: 0 }; // sin tolerancia configurada no se evalúa
  return { ...base, evaluacion: m > 0 ? "tarde" : "puntual", minutos: m };
}

export const ESTADOS_REGISTRO = ["presente", "falta", "justificado", "permiso", "descanso", "vacaciones"] as const;
export type EstadoRegistro = (typeof ESTADOS_REGISTRO)[number];
export const ESTADO_REGISTRO_LABEL: Record<EstadoRegistro, string> = {
  presente: "Asistió", falta: "Falta", justificado: "Justificado", permiso: "Permiso", descanso: "Descanso", vacaciones: "Vacaciones",
};
/** La supervisora corrige la marcación; permisos, descansos y vacaciones los resuelve el administrador. */
export const ESTADOS_SUPERVISORA: EstadoRegistro[] = ["presente", "falta", "justificado"];
export const DIAS_ATRAS_SUPERVISORA = 7;
export const SIN_HORAS: EstadoRegistro[] = ["falta", "permiso", "descanso", "vacaciones"];

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/**
 * Fila resultante de un cambio manual. Lo que no cambia se conserva tal como estaba: nunca se vuelve a evaluar un
 * registro histórico con la tolerancia o el horario de hoy si su hora de entrada no se tocó.
 */
export function prepararCambio(
  previo: RegistroAsistencia | null,
  h: HorarioDia,
  toleranciaVigente: number | null,
  d: { fecha: string; entrada: string; salida: string; estado: EstadoRegistro; observacion: string },
) {
  const programadaEntrada = hhmm(previo?.hora_programada_entrada) ?? (h.estado === "laborable" ? h.entrada : null);
  const programadaSalida = hhmm(previo?.hora_programada_salida) ?? (h.estado === "laborable" ? h.salida : null);
  const horaDe = (iso: string | null | undefined) => (iso ? fmtHora(iso) : "");
  const iso = (t: string) => `${d.fecha}T${t}:00-05:00`;
  const mismaEntrada = !!previo && d.entrada === horaDe(previo.entrada);
  const mismaSalida = !!previo && d.salida === horaDe(previo.salida);

  let minutos = 0;
  let evaluacion: Evaluacion["evaluacion"] | null = null;
  let tolerancia: number | null = null;
  if (d.entrada && mismaEntrada) {
    minutos = previo.minutos_tardanza;
    evaluacion = previo.evaluacion;
    tolerancia = (previo as { tolerancia_aplicada?: number | null }).tolerancia_aplicada ?? null;
  } else if (d.entrada) {
    const t = (previo as { tolerancia_aplicada?: number | null } | null)?.tolerancia_aplicada ?? toleranciaVigente;
    const horario: HorarioDia = programadaEntrada && h.estado !== "pendiente"
      ? { estado: "laborable", version: h.version, entrada: programadaEntrada, salida: programadaSalida ?? programadaEntrada, descansoInicio: null, descansoFin: null }
      : h;
    const ev = evaluarEntrada(horario, t, horaAMinutos(d.entrada));
    ({ minutos, evaluacion, tolerancia } = ev);
  }

  const anticipada = !d.salida ? 0
    : mismaSalida ? previo.minutos_salida_anticipada
    : programadaSalida ? Math.max(0, horaAMinutos(programadaSalida) - horaAMinutos(d.salida)) : 0;

  return {
    hora_programada_entrada: programadaEntrada,
    hora_programada_salida: programadaSalida,
    entrada: !d.entrada ? null : mismaEntrada ? previo.entrada : iso(d.entrada), // conserva los segundos originales
    salida: !d.salida ? null : mismaSalida ? previo.salida : iso(d.salida),
    minutos_tardanza: minutos,
    minutos_salida_anticipada: anticipada,
    tolerancia_aplicada: tolerancia,
    evaluacion,
    estado: d.estado === "presente" && minutos > 0 ? "tarde" : d.estado,
    observacion: d.observacion || null,
  };
}
