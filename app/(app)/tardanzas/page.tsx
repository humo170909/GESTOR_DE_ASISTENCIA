import Link from "next/link";
import { AlarmClock, CalendarX, ClipboardCheck, DoorOpen, MessageSquarePlus, NotebookPen, Pencil, ShieldCheck, Timer } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Seccion, StatCard, Vacio } from "@/components/ui";
import { agregarNotaAction, modificarJustificacionAction, registrarJustificacionAction, revisarJustificacionAction } from "@/features/tardanzas/actions";
import { toleranciaActual } from "@/lib/asistencia/core";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, fmtFechaHora, fmtHora, mesLima, nombreMes, rangoMes } from "@/lib/time";
import type { Asistencia } from "@/types";

export const metadata = { title: "Control de tardanzas — KRD" };

type Resumen = {
  colaborador_id: string; nombre: string; dias_asistidos: number; tardanzas: number; minutos_tardanza: number;
  salidas_anticipadas: number; minutos_salida_anticipada: number; faltas: number;
};
type Justif = {
  id: string; asistencia_id: string; fecha: string; hora_programada: string; hora_real: string; minutos_tardanza: number; motivo: string;
  justificado_en: string; origen: string; estado_revision: "pendiente" | "revisada" | "observada"; observacion_revision: string | null;
  colaborador: { nombres: string; apellidos: string } | null;
  notas: { id: string; nota: string; creado_en: string; autor: { nombre: string } | null }[];
};

export default async function TardanzasPage({ searchParams }: { searchParams: Promise<{ mes?: string; colaborador?: string }> }) {
  const user = await requireModulo("tardanzas");
  const esAdmin = user.rol === "administrador";
  const sp = await searchParams;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? (sp.mes as string) : mesLima();
  const { desde, hasta } = rangoMes(mes);

  const [{ data, error }, { data: jData }, { data: tData }, { data: hData }, { data: cData }, tolerancia] = await Promise.all([
    admin().rpc("resumen_asistencia_mensual", { p_mes: `${mes}-01` }),
    admin().from("justificaciones_tardanza")
      .select("*, colaborador:colaboradores(nombres,apellidos), notas:justificaciones_notas(id,nota,creado_en,autor:perfiles(nombre))")
      .gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false }),
    admin().from("asistencias").select("id,colaborador_id,fecha,entrada,hora_programada_entrada,minutos_tardanza, colaborador:colaboradores(nombres,apellidos)")
      .gt("minutos_tardanza", 0).gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false }),
    admin().from("horarios_colaborador").select("colaborador_id"),
    admin().from("colaboradores").select("id").eq("estado_laboral", "activo"),
    toleranciaActual(),
  ]);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as Resumen[];
  const justificaciones = (jData ?? []) as unknown as Justif[];
  const conJustif = new Set(justificaciones.map((j) => j.asistencia_id));
  const sinJustificar = ((tData ?? []) as unknown as (Pick<Asistencia, "id" | "fecha" | "entrada" | "hora_programada_entrada" | "minutos_tardanza"> & { colaborador: { nombres: string; apellidos: string } | null })[]).filter((t) => !conJustif.has(t.id));
  const conHorario = new Set((hData ?? []).map((h) => h.colaborador_id as string));
  const sinHorario = (cData ?? []).filter((c) => !conHorario.has(c.id as string)).length;

  const totalTard = filas.reduce((s, f) => s + f.tardanzas, 0);
  const totalMin = filas.reduce((s, f) => s + f.minutos_tardanza, 0);
  const totalSal = filas.reduce((s, f) => s + f.salidas_anticipadas, 0);
  const totalFaltas = filas.reduce((s, f) => s + f.faltas, 0);

  let detalle: Asistencia[] = [];
  const sel = filas.find((f) => f.colaborador_id === sp.colaborador);
  if (sel) {
    const { data: d } = await admin().from("asistencias").select("*").eq("colaborador_id", sel.colaborador_id).gte("fecha", desde).lte("fecha", hasta).order("fecha");
    detalle = (d ?? []) as Asistencia[];
  }
  const tonoRev = { pendiente: "info", revisada: "ok", observada: "warn" } as const;

  return (
    <>
      <PageHeader titulo="Control de tardanzas" descripcion={`Resumen de ${nombreMes(mes)}. La tardanza se mide después de aplicar la tolerancia.`}>
        <form className="flex items-center gap-2">
          <input type="month" name="mes" defaultValue={mes} max={mesLima()} className="input" style={{ width: 170 }} />
          <button className="btn">Ver</button>
        </form>
        {esAdmin && <a className="btn" href={`/api/reportes/tardanzas?mes=${mes}&formato=xlsx`}>Excel</a>}
        {esAdmin && <a className="btn" href={`/api/reportes/tardanzas?mes=${mes}&formato=pdf`}>PDF</a>}
      </PageHeader>

      {(tolerancia === null || sinHorario > 0) && (
        <div role="alert" className="grid gap-1 rounded-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">
          {tolerancia === null && <p><b>Tolerancia pendiente de configuración:</b> mientras el administrador no la establezca, no se calculan tardanzas.</p>}
          {sinHorario > 0 && <p><b>{sinHorario} colaborador(es) con horario pendiente de configuración:</b> no se calculan tardanzas ni faltas para ellos. <Link href="/horarios" className="font-semibold underline">Configurar horarios</Link></p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard titulo="Tardanzas" valor={String(totalTard)} icono={AlarmClock} tono="warn" />
        <StatCard titulo="Minutos acumulados" valor={String(totalMin)} icono={Timer} tono="bad" />
        <StatCard titulo="Salidas anticipadas" valor={String(totalSal)} icono={DoorOpen} tono="accent" />
        <StatCard titulo="Faltas" valor={String(totalFaltas)} icono={CalendarX} tono="bad" detalle="Hasta ayer, según horario" />
      </div>

      <Seccion titulo="Reporte mensual general" sinPadding>
        {filas.length === 0 ? <Vacio texto="No hay colaboradores activos." /> : (
          <table className="tbl">
            <thead>
              <tr><th>Colaborador</th><th className="num">Días asistidos</th><th className="num">Tardanzas</th><th className="num">Min. tarde</th><th className="num">Salidas antic.</th><th className="num">Min. antic.</th><th className="num">Faltas</th><th><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.colaborador_id}>
                  <td className="font-semibold">{f.nombre}</td>
                  <td className="num">{f.dias_asistidos}</td>
                  <td className="num">{f.tardanzas > 0 ? <Insignia tono="warn">{f.tardanzas}</Insignia> : 0}</td>
                  <td className="num">{f.minutos_tardanza}</td>
                  <td className="num">{f.salidas_anticipadas}</td>
                  <td className="num">{f.minutos_salida_anticipada}</td>
                  <td className="num">{f.faltas > 0 ? <Insignia tono="bad">{f.faltas}</Insignia> : 0}</td>
                  <td className="text-right"><Link className="btn btn-sm" href={`/tardanzas?mes=${mes}&colaborador=${f.colaborador_id}`}>Detalle</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Seccion>

      {sel && (
        <Seccion titulo={`Reporte individual — ${sel.nombre}`} descripcion={nombreMes(mes)} sinPadding>
          {detalle.length === 0 ? <Vacio texto="Sin registros de asistencia en el mes." /> : (
            <table className="tbl">
              <thead><tr><th>Fecha</th><th>Programada</th><th>Entrada</th><th>Salida</th><th className="num">Tardanza</th><th className="num">Salida antic.</th><th>Estado</th></tr></thead>
              <tbody>
                {detalle.map((a) => (
                  <tr key={a.id}>
                    <td>{fmtFecha(a.fecha)}</td>
                    <td>{a.hora_programada_entrada?.slice(0, 5) ?? <span className="text-warn">Sin horario</span>}</td>
                    <td>{fmtHora(a.entrada)}</td>
                    <td>{fmtHora(a.salida)}</td>
                    <td className="num">{a.minutos_tardanza > 0 ? `${a.minutos_tardanza} min` : "—"}</td>
                    <td className="num">{a.minutos_salida_anticipada > 0 ? `${a.minutos_salida_anticipada} min` : "—"}</td>
                    <td><Insignia tono={a.minutos_tardanza > 0 ? "warn" : a.estado === "presente" ? "ok" : "info"}><span className="capitalize">{a.minutos_tardanza > 0 ? "tarde" : a.estado}</span></Insignia></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Seccion>
      )}

      <Seccion titulo="Tardanzas sin justificar" descripcion={`${nombreMes(mes)} · la justificación no elimina la tardanza`} sinPadding>
        {sinJustificar.length === 0 ? <Vacio texto="No hay tardanzas pendientes de justificación." /> : (
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Colaborador</th><th>Programada</th><th>Ingreso</th><th className="num">Tardanza</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {sinJustificar.map((t) => (
                <tr key={t.id}>
                  <td>{fmtFecha(t.fecha)}</td>
                  <td className="font-semibold">{t.colaborador ? `${t.colaborador.apellidos}, ${t.colaborador.nombres}` : "—"}</td>
                  <td>{t.hora_programada_entrada?.slice(0, 5)}</td>
                  <td>{fmtHora(t.entrada)}</td>
                  <td className="num"><Insignia tono="warn">{t.minutos_tardanza} min</Insignia></td>
                  <td className="text-right">
                    <DialogButton small label={<><MessageSquarePlus size={14} /> Registrar justificación</>} title="Justificación de tardanza">
                      <ActionForm action={registrarJustificacionAction} submitLabel="Registrar justificación">
                        <input type="hidden" name="asistencia_id" value={t.id} />
                        <p className="text-[13px]">Registra el motivo que explicó el colaborador. La tardanza se mantiene; la justificación se revisa por separado.</p>
                        <Campo etiqueta="Motivo de la tardanza (obligatorio)"><textarea name="motivo" required minLength={5} maxLength={500} rows={3} className="input" /></Campo>
                      </ActionForm>
                    </DialogButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Seccion>

      <Seccion titulo="Justificaciones de tardanza" descripcion={esAdmin ? "Revisa, observa o corrige (con auditoría)." : "Consulta y seguimiento."} sinPadding>
        {justificaciones.length === 0 ? <Vacio texto="No hay justificaciones en este mes." /> : (
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Colaborador</th><th>Programada / Real</th><th className="num">Min.</th><th>Motivo</th><th>Revisión</th><th>Seguimiento</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {justificaciones.map((j) => (
                <tr key={j.id}>
                  <td className="whitespace-nowrap">{fmtFecha(j.fecha)}<span className="block text-[11px] text-muted">Justificado {fmtFechaHora(j.justificado_en)}</span></td>
                  <td className="font-semibold">{j.colaborador ? `${j.colaborador.apellidos}, ${j.colaborador.nombres}` : "—"}<span className="block text-[11px] font-normal capitalize text-muted">vía {j.origen}</span></td>
                  <td className="tabular-nums">{j.hora_programada.slice(0, 5)} / {fmtHora(j.hora_real)}</td>
                  <td className="num">{j.minutos_tardanza}</td>
                  <td className="max-w-[240px]">{j.motivo}</td>
                  <td><Insignia tono={tonoRev[j.estado_revision]}><span className="capitalize">{j.estado_revision}</span></Insignia>{j.observacion_revision && <span className="block max-w-[180px] text-[11px] text-muted">{j.observacion_revision}</span>}</td>
                  <td className="max-w-[220px] text-[12px]">
                    {j.notas.length === 0 ? <span className="text-muted">—</span> : j.notas.slice().sort((a, b) => a.creado_en.localeCompare(b.creado_en)).map((n) => (
                      <p key={n.id}><span className="text-muted">{n.autor?.nombre}:</span> {n.nota}</p>
                    ))}
                  </td>
                  <td>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <DialogButton small variante="" label={<NotebookPen size={14} />} title="Seguimiento de la justificación">
                        <ActionForm action={agregarNotaAction} submitLabel="Agregar nota">
                          <input type="hidden" name="justificacion_id" value={j.id} />
                          <Campo etiqueta="Nota de seguimiento"><textarea name="nota" required minLength={3} maxLength={500} rows={3} className="input" /></Campo>
                        </ActionForm>
                      </DialogButton>
                      {esAdmin && (
                        <>
                          <DialogButton small variante="" label={<ShieldCheck size={14} />} title="Revisar justificación">
                            <ActionForm action={revisarJustificacionAction} submitLabel="Registrar revisión" reset={false}>
                              <input type="hidden" name="justificacion_id" value={j.id} />
                              <Campo etiqueta="Resultado de la revisión">
                                <select name="estado" className="input" defaultValue="revisada"><option value="revisada">Revisada</option><option value="observada">Observada</option></select>
                              </Campo>
                              <Campo etiqueta="Observación" ayuda="Obligatoria si se observa."><textarea name="observacion" rows={3} maxLength={300} className="input" /></Campo>
                            </ActionForm>
                          </DialogButton>
                          <DialogButton small variante="" label={<Pencil size={14} />} title="Modificar justificación">
                            <ActionForm action={modificarJustificacionAction} submitLabel="Guardar modificación" reset={false}>
                              <input type="hidden" name="justificacion_id" value={j.id} />
                              <Campo etiqueta="Motivo de la tardanza"><textarea name="motivo" required minLength={5} maxLength={500} rows={3} defaultValue={j.motivo} className="input" /></Campo>
                              <Campo etiqueta="Motivo de la modificación (obligatorio)"><input name="motivo_cambio" required minLength={5} maxLength={300} className="input" /></Campo>
                              <p className="flex items-center gap-1 text-[12px] text-muted"><ClipboardCheck size={13} /> Queda auditado con el valor anterior.</p>
                            </ActionForm>
                          </DialogButton>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Seccion>
    </>
  );
}
