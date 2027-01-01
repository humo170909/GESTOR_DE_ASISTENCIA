import { CalendarClock } from "lucide-react";
import { Insignia, Seccion } from "@/components/ui";
import { MarcarAsistencia, TardanzasSinJustificar, type TardanzaPendiente } from "@/features/rrhh/MarcarAsistencia";
import { estadoDeHoy } from "@/lib/asistencia/core";
import { horarioDelDia, PENDIENTE, textoHorario, type VersionHorario } from "@/lib/horarios";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, fmtFechaHora, fmtHora, hoyLima, sumarDias } from "@/lib/time";
import { MEDIO_COMUNICACION_LABEL, TIPO_PERMISO_LABEL, type TipoPermiso } from "@/types";

/** Marcación, tardanzas y permisos del propio usuario (cualquier rol con ficha de colaborador). */
export async function MiAsistencia({ colaboradorId }: { colaboradorId: string }) {
  const hoy = hoyLima();
  const desde30 = sumarDias(hoy, -30);
  const [estado, { data: vData }, { data: tData }, { data: jData }, { data: pData }] = await Promise.all([
    estadoDeHoy(colaboradorId),
    admin().from("horarios_colaborador").select("*").eq("colaborador_id", colaboradorId),
    admin().from("asistencias").select("id,fecha,entrada,hora_programada_entrada,minutos_tardanza").eq("colaborador_id", colaboradorId).gt("minutos_tardanza", 0).gte("fecha", desde30).order("fecha", { ascending: false }),
    admin().from("justificaciones_tardanza").select("asistencia_id,estado_revision,observacion_revision").eq("colaborador_id", colaboradorId).gte("fecha", desde30),
    admin().from("solicitudes_permiso").select("id,tipo,fecha_inicio,fecha_fin,estado,comunicado_en,comunicacion_medio,resolucion_motivo").eq("colaborador_id", colaboradorId).order("creado_en", { ascending: false }).limit(8),
  ]);
  const versiones = (vData ?? []) as VersionHorario[];
  const hHoy = horarioDelDia(versiones, hoy);
  const justif = new Map((jData ?? []).map((j) => [j.asistencia_id as string, j]));
  const sinJustificar: TardanzaPendiente[] = (tData ?? []).filter((t) => !justif.has(t.id)).map((t) => ({
    asistenciaId: t.id, minutos: t.minutos_tardanza, programada: String(t.hora_programada_entrada).slice(0, 5), hora: fmtHora(t.entrada), fecha: fmtFecha(t.fecha),
  }));
  const permisos = (pData ?? []) as { id: string; tipo: TipoPermiso; fecha_inicio: string; fecha_fin: string; estado: string; comunicado_en: string | null; comunicacion_medio: keyof typeof MEDIO_COMUNICACION_LABEL | null; resolucion_motivo: string | null }[];
  return (
      <>
      <Seccion titulo="Mi asistencia de hoy" descripcion="La asistencia se registra únicamente desde esta plataforma.">
        <p className="mb-2 flex items-center gap-2 text-[13px]">
          <CalendarClock size={15} className="text-primary" />
          {hHoy.estado === "pendiente" ? <span className="font-semibold text-warn">{PENDIENTE}</span> : <>Horario de hoy: <b>{textoHorario(hHoy)}</b></>}
        </p>
        <p className="mb-4 whitespace-pre-line rounded-lg bg-surface-2 px-4 py-3">{estado}</p>
        <MarcarAsistencia />
      </Seccion>
      <Seccion titulo="Mis tardanzas sin justificar" descripcion="Últimos 30 días. La justificación no elimina la tardanza; será revisada.">
        <TardanzasSinJustificar items={sinJustificar} />
        {justif.size > 0 && (
          <ul className="mt-4 grid gap-1 text-[12px] text-muted">
            {[...justif.values()].slice(0, 5).map((j) => (
              <li key={j.asistencia_id}>Justificación registrada · revisión: <b className="text-fg">{j.estado_revision}</b>{j.observacion_revision && ` — ${j.observacion_revision}`}</li>
            ))}
          </ul>
        )}
      </Seccion>
      {permisos.length > 0 && (
        <Seccion titulo="Mis permisos" sinPadding>
          <table className="tbl">
            <thead><tr><th>Tipo</th><th>Periodo</th><th>Estado</th><th>Comunicación</th></tr></thead>
            <tbody>
              {permisos.map((p) => (
                <tr key={p.id}>
                  <td>{TIPO_PERMISO_LABEL[p.tipo]}</td>
                  <td>{fmtFecha(p.fecha_inicio)}{p.fecha_fin !== p.fecha_inicio && ` – ${fmtFecha(p.fecha_fin)}`}</td>
                  <td><Insignia tono={p.estado === "aprobado" ? "ok" : p.estado === "rechazado" ? "bad" : p.estado === "observado" ? "warn" : "info"}><span className="capitalize">{p.estado}</span></Insignia>{p.resolucion_motivo && <span className="block text-[11px] text-muted">{p.resolucion_motivo}</span>}</td>
                  <td>{p.comunicado_en ? `${p.comunicacion_medio ? MEDIO_COMUNICACION_LABEL[p.comunicacion_medio] : ""} · ${fmtFechaHora(p.comunicado_en)}` : <span className="text-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Seccion>
      )}
    </>
  );
}
