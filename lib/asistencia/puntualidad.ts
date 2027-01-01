// Clasificación de asistencia día por día (cálculo puro, solo lectura: nunca modifica registros).
// ÚNICA fuente de las cifras de Asistencia, Control de tardanzas y Reportes.
import { horarioDelDia, type VersionHorario } from "@/lib/horarios";
import { horaAMinutos, sumarDias } from "@/lib/time";
import type { Asistencia } from "@/types";

export type RegistroAsistencia = Asistencia & { evaluacion: "puntual" | "tarde" | "sin_horario" | "sin_tolerancia" | null };
export type Ausencia = { tipo: "permiso" | "descanso" | "vacaciones" | "justificacion"; fecha_inicio: string; fecha_fin: string; motivo: string | null };
export type PermisoHoras = { fecha_inicio: string; hora_inicio: string; hora_fin: string };
export type JustificacionDia = { asistencia_id: string; motivo: string; estado_revision: "pendiente" | "revisada" | "observada" };

export type EstadoDia =
  | "puntual" | "tardanza" | "falta" | "salida_anticipada" | "descanso" | "permiso"
  | "vacaciones" | "justificacion" | "sin_horario" | "sin_evaluar" | "pendiente" | "falta_no_computada";

export type Dia = {
  fecha: string;
  futuro: boolean;
  programado: boolean; // laborable según horario, hasta hoy
  evaluable: boolean; // cuenta para el porcentaje de puntualidad
  falta: boolean;
  programadaEntrada: string | null;
  programadaSalida: string | null;
  entrada: string | null;
  salida: string | null;
  minutosTardanza: number;
  minutosAnticipada: number;
  estados: EstadoDia[];
  justificacion: JustificacionDia | null;
  observaciones: string[];
  registro: { estado: Asistencia["estado"]; observacion: string | null } | null; // fila guardada, si existe
};

export type Indicadores = {
  programados: number;
  asistidos: number;
  evaluables: number;
  puntuales: number;
  tardanzas: number;
  minutosTardanza: number;
  tardanzasJustificadas: number;
  tardanzasNoJustificadas: number;
  justificacionesPendientes: number; // tardanzas sin justificación o con justificación aún no revisada
  faltas: number;
  salidasAnticipadas: number;
  minutosAnticipada: number;
  permisos: number; // días con permiso aprobado
  porcentaje: number | null; // null = sin días evaluables
};

export const FILTROS = ["todos", "tardanzas", "faltas", "puntuales", "salidas", "pendientes", "permisos"] as const;
export type Filtro = (typeof FILTROS)[number];
export const FILTRO_LABEL: Record<Filtro, string> = {
  todos: "Todos los colaboradores",
  tardanzas: "Con tardanzas",
  faltas: "Con faltas",
  puntuales: "Puntuales",
  salidas: "Con salidas anticipadas",
  pendientes: "Con justificaciones pendientes",
  permisos: "Con permisos",
};

export function cumpleFiltro(i: Indicadores, filtro: Filtro): boolean {
  switch (filtro) {
    case "tardanzas": return i.tardanzas > 0;
    case "faltas": return i.faltas > 0;
    case "puntuales": return i.evaluables > 0 && i.tardanzas === 0;
    case "salidas": return i.salidasAnticipadas > 0;
    case "pendientes": return i.justificacionesPendientes > 0;
    case "permisos": return i.permisos > 0;
    default: return true;
  }
}

/** Suma los indicadores de cualquier grupo de días (semana, mes o rango). */
export function totalizar(dias: Dia[]): Indicadores {
  const i: Indicadores = {
    programados: 0, asistidos: 0, evaluables: 0, puntuales: 0, tardanzas: 0, minutosTardanza: 0,
    tardanzasJustificadas: 0, tardanzasNoJustificadas: 0, justificacionesPendientes: 0,
    faltas: 0, salidasAnticipadas: 0, minutosAnticipada: 0, permisos: 0, porcentaje: null,
  };
  for (const d of dias) {
    if (d.programado) i.programados++;
    if (d.entrada) i.asistidos++;
    if (d.falta) i.faltas++;
    if (!d.futuro && d.estados.includes("permiso")) i.permisos++;
    if (d.evaluable) {
      i.evaluables++;
      if (d.minutosTardanza === 0) i.puntuales++;
    }
    if (d.minutosTardanza > 0) {
      i.tardanzas++;
      i.minutosTardanza += d.minutosTardanza;
      if (d.justificacion && d.justificacion.estado_revision !== "observada") i.tardanzasJustificadas++;
      else i.tardanzasNoJustificadas++;
      if (d.justificacion?.estado_revision !== "revisada") i.justificacionesPendientes++;
    }
    if (d.minutosAnticipada > 0) {
      i.salidasAnticipadas++;
      i.minutosAnticipada += d.minutosAnticipada;
    }
  }
  i.porcentaje = i.evaluables ? Math.round((i.puntuales / i.evaluables) * 1000) / 10 : null;
  return i;
}

const SIN_FALTA = ["permiso", "descanso", "vacaciones", "justificado"];
const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

export function calcularPeriodo({
  desde, hasta, hoy, fechaIngreso, activo = true, versiones, asistencias, ausencias, permisos, justificaciones,
}: {
  desde: string;
  hasta: string;
  hoy: string;
  fechaIngreso: string;
  activo?: boolean; // a quien ya no está activo no se le calculan faltas
  versiones: VersionHorario[];
  asistencias: RegistroAsistencia[];
  ausencias: Ausencia[];
  permisos: PermisoHoras[];
  justificaciones: JustificacionDia[];
}): Dia[] {
  const porFecha = new Map(asistencias.map((a) => [a.fecha, a]));
  const porAsistencia = new Map(justificaciones.map((j) => [j.asistencia_id, j]));
  const dias: Dia[] = [];

  for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
    const a = porFecha.get(fecha) ?? null;
    const enPlanilla = fecha >= fechaIngreso;
    if (!a && !enPlanilla) continue;

    const futuro = fecha > hoy;
    const h = horarioDelDia(versiones, fecha);
    const aus = ausencias.find((z) => z.fecha_inicio <= fecha && z.fecha_fin >= fecha) ?? null;
    const permisosDia = permisos.filter((p) => p.fecha_inicio === fecha);
    const programadaEntrada = hhmm(a?.hora_programada_entrada) ?? (h.estado === "laborable" ? h.entrada : null);
    const programadaSalida = hhmm(a?.hora_programada_salida) ?? (h.estado === "laborable" ? h.salida : null);
    const justificacion = a ? (porAsistencia.get(a.id) ?? null) : null;
    const minTarde = a?.minutos_tardanza ?? 0;
    const minAntic = a?.minutos_salida_anticipada ?? 0;

    // Un permiso por horas que empieza antes (o a la hora) de la entrada programada afecta el ingreso
    const permisoEnEntrada = programadaEntrada !== null &&
      permisosDia.some((p) => horaAMinutos(p.hora_inicio) <= horaAMinutos(programadaEntrada));
    const evaluado = a?.evaluacion === "puntual" || a?.evaluacion === "tarde" || (a?.evaluacion == null && !!a?.hora_programada_entrada);
    const evaluable = !futuro && enPlanilla && !!a?.entrada && evaluado && h.estado !== "descanso" && !aus && !SIN_FALTA.includes(a.estado) && !permisoEnEntrada;
    // Hoy todavía no hay faltas automáticas; solo cuenta la que alguien registró expresamente
    const diaCerrado = fecha < hoy || (fecha === hoy && a?.estado === "falta");
    const falta = activo && enPlanilla && diaCerrado && h.estado === "laborable" && !a?.entrada && !(a && SIN_FALTA.includes(a.estado)) && !aus;

    const estados: EstadoDia[] = [];
    if (aus?.tipo === "permiso" || a?.estado === "permiso" || permisosDia.length > 0) estados.push("permiso");
    if (aus?.tipo === "vacaciones" || a?.estado === "vacaciones") estados.push("vacaciones");
    if (aus?.tipo === "justificacion" || a?.estado === "justificado") estados.push("justificacion");
    if (aus?.tipo === "descanso" || a?.estado === "descanso" || (!a?.entrada && h.estado === "descanso")) estados.push("descanso");
    if (falta) estados.push("falta");
    if (minTarde > 0) estados.push("tardanza");
    else if (evaluable) estados.push("puntual");
    if (minAntic > 0) estados.push("salida_anticipada");
    if (estados.length === 0 || (estados.length === 1 && estados[0] === "salida_anticipada")) {
      if (a?.estado === "falta" && !a.entrada) estados.push("falta_no_computada");
      else if (h.estado === "pendiente" && !programadaEntrada) estados.push("sin_horario");
      else if (a?.entrada) estados.push("sin_evaluar");
      else estados.push("pendiente");
    }

    dias.push({
      fecha,
      futuro,
      programado: !futuro && enPlanilla && h.estado === "laborable",
      evaluable,
      falta,
      programadaEntrada,
      programadaSalida,
      entrada: a?.entrada ?? null,
      salida: a?.salida ?? null,
      minutosTardanza: minTarde,
      minutosAnticipada: minAntic,
      estados,
      justificacion,
      observaciones: [
        a?.observacion,
        aus?.motivo,
        ...permisosDia.map((p) => `Permiso por horas ${p.hora_inicio.slice(0, 5)}–${p.hora_fin.slice(0, 5)}`),
      ].filter((t): t is string => !!t),
      registro: a ? { estado: a.estado, observacion: a.observacion } : null,
    });
  }
  return dias;
}
