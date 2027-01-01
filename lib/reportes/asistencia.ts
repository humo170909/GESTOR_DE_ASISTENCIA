import "server-only";
import { asistenciaPeriodo } from "@/lib/asistencia/consultas";
import { ESTADOS } from "@/lib/asistencia/estados";
import { totalizar } from "@/lib/asistencia/puntualidad";
import { DIAS_CORTOS } from "@/lib/horarios";
import type { Reporte } from "@/lib/reportes/build";
import type { FiltroReporte } from "@/lib/reportes/periodo";
import { admin } from "@/lib/supabase/admin";
import { todas } from "@/lib/supabase/paginar";
import { coincide, nombreCompleto } from "@/lib/texto";
import { fmtFecha, fmtHora, isoDiaSemana } from "@/lib/time";
import { TIPO_PERMISO_LABEL, type TipoPermiso } from "@/types";

const pct = (p: number | null) => (p === null ? "Sin datos suficientes" : `${p}%`);

/**
 * Reporte de asistencia con filtros. La MISMA función alimenta la pantalla y las exportaciones Excel/PDF,
 * por eso no pueden diferir. Solo lo puede llamar quien ya validó el módulo "reportes".
 */
export async function reporteAsistencia(f: FiltroReporte): Promise<Reporte> {
  const todos = await asistenciaPeriodo(f.desde, f.hasta, { colaboradorId: f.colaborador ?? undefined, incluirInactivos: true });
  const personas = f.colaborador ? todos : todos.filter((c) => coincide(`${c.nombres} ${c.apellidos} ${c.dni}`, f.q));
  const periodo = f.desde === f.hasta ? fmtFecha(f.desde) : `${fmtFecha(f.desde)} al ${fmtFecha(f.hasta)}`;

  // Solicitudes de permiso que tocan el periodo (cualquier estado)
  type P = { colaborador_id: string; tipo: TipoPermiso; fecha_inicio: string; fecha_fin: string; hora_inicio: string | null; hora_fin: string | null; motivo: string; estado: string };
  const ids = new Set(personas.map((p) => p.id));
  const permisos = (await todas<P>((a, b) => {
    let q = admin().from("solicitudes_permiso").select("colaborador_id,tipo,fecha_inicio,fecha_fin,hora_inicio,hora_fin,motivo,estado")
      .lte("fecha_inicio", f.hasta).gte("fecha_fin", f.desde);
    if (f.colaborador) q = q.eq("colaborador_id", f.colaborador);
    return q.order("fecha_inicio").order("id").range(a, b);
  })).filter((p) => ids.has(p.colaborador_id));
  const nombre = new Map(personas.map((p) => [p.id, nombreCompleto(p)]));
  const extra = {
    titulo: "Solicitudes de permiso",
    columnas: ["Colaborador", "Tipo", "Desde", "Hasta", "Horas", "Estado", "Motivo"],
    filas: permisos.map((p) => [nombre.get(p.colaborador_id) ?? "", TIPO_PERMISO_LABEL[p.tipo], fmtFecha(p.fecha_inicio), fmtFecha(p.fecha_fin), p.hora_inicio ? `${p.hora_inicio.slice(0, 5)}–${p.hora_fin?.slice(0, 5)}` : "", p.estado, p.motivo]),
  };

  if (f.colaborador) {
    const c = personas[0];
    const dias = (c?.dias ?? []).filter((d) => !d.futuro);
    const i = totalizar(dias);
    return {
      titulo: c ? `Asistencia de ${c.nombres} ${c.apellidos}` : "Asistencia del colaborador",
      subtitulo: periodo,
      resumen: c ? [
        ["DNI", c.dni], ["Cargo", c.cargo], ["Área", c.area],
        ["Asistencias", i.asistidos], ["Días puntuales", i.puntuales], ["Puntualidad", pct(i.porcentaje)],
        ["Tardanzas", i.tardanzas], ["Minutos de tardanza", i.minutosTardanza], ["Justificadas", i.tardanzasJustificadas], ["No justificadas", i.tardanzasNoJustificadas],
        ["Faltas", i.faltas], ["Salidas anticipadas", i.salidasAnticipadas], ["Minutos de salida anticipada", i.minutosAnticipada], ["Días con permiso", i.permisos],
      ] : [],
      columnas: ["Fecha", "Día", "Programado", "Entrada", "Salida", "Min. tarde", "Min. antic.", "Estado", "Justificación", "Observaciones"],
      filas: dias.map((d) => [
        fmtFecha(d.fecha), DIAS_CORTOS[isoDiaSemana(d.fecha) - 1],
        d.programadaEntrada ? `${d.programadaEntrada}–${d.programadaSalida ?? ""}` : "",
        d.entrada ? fmtHora(d.entrada) : "", d.salida ? fmtHora(d.salida) : "",
        d.minutosTardanza, d.minutosAnticipada,
        d.estados.map((e) => ESTADOS[e].texto).join(", "),
        d.justificacion ? `${d.justificacion.motivo} (${d.justificacion.estado_revision})` : d.minutosTardanza > 0 ? "Sin justificar" : "",
        d.observaciones.join(" · "),
      ]),
      extra,
    };
  }

  return {
    titulo: "Asistencia por colaborador",
    subtitulo: f.q ? `${periodo} · búsqueda: ${f.q}` : periodo,
    columnas: ["Colaborador", "DNI", "Asistencias", "Puntuales", "Puntualidad", "Tardanzas", "Min. tarde", "Justificadas", "Faltas", "Salidas antic.", "Min. antic.", "Días con permiso"],
    filas: personas.map((c) => {
      const i = totalizar(c.dias);
      return [nombreCompleto(c), c.dni, i.asistidos, i.puntuales, pct(i.porcentaje), i.tardanzas, i.minutosTardanza, i.tardanzasJustificadas, i.faltas, i.salidasAnticipadas, i.minutosAnticipada, i.permisos];
    }),
    extra,
  };
}
