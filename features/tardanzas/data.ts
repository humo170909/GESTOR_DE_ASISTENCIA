import "server-only";
import { calcularMes, type Ausencia, type JustificacionDia, type PermisoHoras, type RegistroAsistencia } from "@/lib/asistencia/puntualidad";
import type { VersionHorario } from "@/lib/horarios";
import { admin } from "@/lib/supabase/admin";
import { hoyLima, rangoMes } from "@/lib/time";
import type { Colaborador } from "@/types";

type Respuesta<T> = { data: T[] | null; error: { message: string } | null };

/** Lee todas las filas paginando (PostgREST limita a 1000 por solicitud). */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<unknown>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 50; i++) {
    const { data, error } = (await pagina(i * 1000, i * 1000 + 999)) as Respuesta<T>;
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

function agrupar<T extends { colaborador_id: string }>(filas: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const lista = m.get(f.colaborador_id);
    if (lista) lista.push(f);
    else m.set(f.colaborador_id, [f]);
  }
  return m;
}

export type FichaColaborador = Pick<Colaborador, "id" | "nombres" | "apellidos" | "dni" | "cargo" | "area" | "fecha_ingreso"> &
  ReturnType<typeof calcularMes>;

/**
 * Indicadores del mes de todos los colaboradores activos, con un número fijo de consultas (sin una por persona).
 * Usa la service role: quien llama DEBE haber validado antes el acceso con requireModulo("tardanzas").
 */
export async function puntualidadMensual(mes: string): Promise<FichaColaborador[]> {
  const { desde, hasta } = rangoMes(mes);
  const db = admin();
  type Con<T> = T & { colaborador_id: string };

  const [colaboradores, versiones, asistencias, ausencias, permisos, justificaciones] = await Promise.all([
    todas<Omit<FichaColaborador, "dias" | "indicadores">>((a, b) =>
      db.from("colaboradores").select("id,nombres,apellidos,dni,cargo,area,fecha_ingreso")
        .eq("estado_laboral", "activo").order("apellidos").order("nombres").order("id").range(a, b)),
    todas<VersionHorario>((a, b) =>
      db.from("horarios_colaborador").select("*").lte("vigente_desde", hasta).order("id").range(a, b)),
    todas<RegistroAsistencia>((a, b) =>
      db.from("asistencias").select("*").gte("fecha", desde).lte("fecha", hasta).order("id").range(a, b)),
    todas<Con<Ausencia>>((a, b) =>
      db.from("ausencias").select("colaborador_id,tipo,fecha_inicio,fecha_fin,motivo")
        .lte("fecha_inicio", hasta).gte("fecha_fin", desde).order("id").range(a, b)),
    todas<Con<PermisoHoras>>((a, b) =>
      db.from("solicitudes_permiso").select("colaborador_id,fecha_inicio,hora_inicio,hora_fin")
        .eq("estado", "aprobado").not("hora_inicio", "is", null).gte("fecha_inicio", desde).lte("fecha_inicio", hasta).order("id").range(a, b)),
    todas<Con<JustificacionDia>>((a, b) =>
      db.from("justificaciones_tardanza").select("colaborador_id,asistencia_id,motivo,estado_revision")
        .gte("fecha", desde).lte("fecha", hasta).order("id").range(a, b)),
  ]);

  const v = agrupar(versiones);
  const as = agrupar(asistencias);
  const au = agrupar(ausencias);
  const pe = agrupar(permisos);
  const ju = agrupar(justificaciones);
  const hoy = hoyLima();

  return colaboradores.map((c) => ({
    ...c,
    ...calcularMes({
      desde, hasta, hoy,
      fechaIngreso: c.fecha_ingreso,
      versiones: v.get(c.id) ?? [],
      asistencias: as.get(c.id) ?? [],
      ausencias: au.get(c.id) ?? [],
      permisos: pe.get(c.id) ?? [],
      justificaciones: ju.get(c.id) ?? [],
    }),
  }));
}
