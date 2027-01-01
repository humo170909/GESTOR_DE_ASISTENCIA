import "server-only";
import { calcularPeriodo, type Ausencia, type Dia, type JustificacionDia, type PermisoHoras, type RegistroAsistencia } from "@/lib/asistencia/puntualidad";
import type { VersionHorario } from "@/lib/horarios";
import { admin } from "@/lib/supabase/admin";
import { todas } from "@/lib/supabase/paginar";
import { hoyLima } from "@/lib/time";
import type { Colaborador } from "@/types";

export type AsistenciaColaborador = Pick<Colaborador, "id" | "perfil_id" | "nombres" | "apellidos" | "dni" | "cargo" | "area" | "fecha_ingreso" | "estado_laboral"> & {
  versiones: VersionHorario[];
  dias: Dia[];
};

function agrupar<T extends { colaborador_id: string }>(filas: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const lista = m.get(f.colaborador_id);
    if (lista) lista.push(f);
    else m.set(f.colaborador_id, [f]);
  }
  return m;
}

/**
 * Asistencia clasificada de un periodo, con un número fijo de consultas (no una por persona).
 * Usa la service role: quien llama DEBE haber validado antes el rol (requireModulo / assertModulo).
 * `incluirInactivos` agrega a quienes ya no están activos pero tienen registros en el periodo (historial).
 */
export async function asistenciaPeriodo(
  desde: string,
  hasta: string,
  { colaboradorId, incluirInactivos = false }: { colaboradorId?: string; incluirInactivos?: boolean } = {},
): Promise<AsistenciaColaborador[]> {
  const db = admin();
  type Con<T> = T & { colaborador_id: string };
  // Limita cada consulta a una sola persona cuando se pide su detalle
  // (sin restricción genérica: los tipos del constructor de Supabase son demasiado profundos para comprobarla)
  const solo = <Q,>(q: Q, columna = "colaborador_id"): Q => (colaboradorId ? (q as unknown as { eq(c: string, v: string): Q }).eq(columna, colaboradorId) : q);

  const [colaboradores, versiones, asistencias, ausencias, permisos, justificaciones] = await Promise.all([
    todas<Omit<AsistenciaColaborador, "versiones" | "dias">>((a, b) => {
      let q = solo(db.from("colaboradores").select("id,perfil_id,nombres,apellidos,dni,cargo,area,fecha_ingreso,estado_laboral"), "id");
      if (!incluirInactivos) q = q.eq("estado_laboral", "activo");
      return q.order("apellidos").order("nombres").order("id").range(a, b);
    }),
    todas<VersionHorario>((a, b) =>
      solo(db.from("horarios_colaborador").select("*")).lte("vigente_desde", hasta).order("id").range(a, b)),
    todas<RegistroAsistencia>((a, b) =>
      solo(db.from("asistencias").select("*")).gte("fecha", desde).lte("fecha", hasta).order("id").range(a, b)),
    todas<Con<Ausencia>>((a, b) =>
      solo(db.from("ausencias").select("colaborador_id,tipo,fecha_inicio,fecha_fin,motivo")).lte("fecha_inicio", hasta).gte("fecha_fin", desde).order("id").range(a, b)),
    todas<Con<PermisoHoras>>((a, b) =>
      solo(db.from("solicitudes_permiso").select("colaborador_id,fecha_inicio,hora_inicio,hora_fin")).eq("estado", "aprobado").not("hora_inicio", "is", null).gte("fecha_inicio", desde).lte("fecha_inicio", hasta).order("id").range(a, b)),
    todas<Con<JustificacionDia>>((a, b) =>
      solo(db.from("justificaciones_tardanza").select("colaborador_id,asistencia_id,motivo,estado_revision")).gte("fecha", desde).lte("fecha", hasta).order("id").range(a, b)),
  ]);

  const v = agrupar(versiones);
  const as = agrupar(asistencias);
  const au = agrupar(ausencias);
  const pe = agrupar(permisos);
  const ju = agrupar(justificaciones);
  const hoy = hoyLima();

  return colaboradores
    .filter((c) => c.estado_laboral === "activo" || as.has(c.id))
    .map((c) => ({
      ...c,
      versiones: v.get(c.id) ?? [],
      dias: calcularPeriodo({
        desde, hasta, hoy,
        fechaIngreso: c.fecha_ingreso,
        activo: c.estado_laboral === "activo",
        versiones: v.get(c.id) ?? [],
        asistencias: as.get(c.id) ?? [],
        ausencias: au.get(c.id) ?? [],
        permisos: pe.get(c.id) ?? [],
        justificaciones: ju.get(c.id) ?? [],
      }),
    }));
}
