import { Ban, BellRing, CheckCircle2, FileCheck2, FilePlus2, MessageSquareText, Paperclip, Scale } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Paginador, Seccion, StatCard, Vacio } from "@/components/ui";
import { cancelarPermisoAction, comunicarPermisoAction, crearSolicitudAction, resolverPermisoAction } from "@/features/permisos/actions";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { urlsFirmadas } from "@/lib/storage";
import { fmtFecha, fmtFechaHora, hoyLima, rangoMes } from "@/lib/time";
import { MEDIOS_COMUNICACION, MEDIO_COMUNICACION_LABEL, TIPOS_PERMISO, TIPO_PERMISO_LABEL, type EstadoPermiso, type TipoPermiso } from "@/types";

export const metadata = { title: "Permisos — KRD" };

type Fila = {
  id: string; colaborador_id: string; tipo: TipoPermiso; fecha_solicitud: string; fecha_inicio: string; fecha_fin: string;
  hora_inicio: string | null; hora_fin: string | null; motivo: string; observaciones: string | null; documento_path: string | null;
  estado: EstadoPermiso; con_goce: boolean | null; creado_por: string; creado_en: string; resuelto_por: string | null; resuelto_en: string | null;
  resolucion_motivo: string | null; comunicado_en: string | null; comunicado_por: string | null; comunicacion_medio: keyof typeof MEDIO_COMUNICACION_LABEL | null;
  comunicacion_constancia: string | null; cancelado_motivo: string | null;
  colaborador: { nombres: string; apellidos: string } | null;
};

const TONO: Record<EstadoPermiso, "ok" | "warn" | "bad" | "info" | undefined> = { pendiente: "info", aprobado: "ok", rechazado: "bad", observado: "warn", cancelado: undefined };
const ESTADOS: EstadoPermiso[] = ["pendiente", "aprobado", "observado", "rechazado", "cancelado"];

export default async function PermisosPage({ searchParams }: { searchParams: Promise<{ estado?: string; mes?: string; p?: string }> }) {
  const user = await requireModulo("permisos");
  const esAdmin = user.rol === "administrador";
  const sp = await searchParams;
  const hoy = hoyLima();
  const estadoF = ESTADOS.find((e) => e === sp.estado);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? (sp.mes as string) : "";

  const POR_PAGINA = 20;
  const pagina = Math.max(1, Math.min(500, Math.floor(Number(sp.p) || 1)));
  let q = admin()
    .from("solicitudes_permiso")
    .select("*, colaborador:colaboradores(nombres,apellidos)", { count: "exact" })
    .order("creado_en", { ascending: false })
    .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);
  if (estadoF) q = q.eq("estado", estadoF);
  if (mes) q = q.gte("fecha_inicio", rangoMes(mes).desde).lte("fecha_inicio", rangoMes(mes).hasta);
  const cuenta = () => admin().from("solicitudes_permiso").select("id", { count: "exact", head: true });
  const [{ data: sData, count: total }, { data: cData }, { count: pendientes }, { count: porComunicar }, { count: aprobadas }] = await Promise.all([
    q,
    admin().from("colaboradores").select("id,nombres,apellidos").eq("estado_laboral", "activo").order("apellidos"),
    cuenta().in("estado", ["pendiente", "observado"]),
    cuenta().in("estado", ["aprobado", "rechazado", "observado"]).is("comunicado_en", null),
    cuenta().eq("estado", "aprobado"),
  ]);
  const filas = (sData ?? []) as unknown as Fila[];
  const colabs = (cData ?? []) as { id: string; nombres: string; apellidos: string }[];

  const personas = [...new Set(filas.flatMap((f) => [f.creado_por, f.resuelto_por, f.comunicado_por]).filter(Boolean))] as string[];
  const { data: pf } = personas.length ? await admin().from("perfiles").select("id,nombre").in("id", personas) : { data: [] };
  const nom = new Map((pf ?? []).map((p) => [p.id as string, p.nombre as string]));
  const docs = await urlsFirmadas("permisos", filas.map((f) => f.documento_path));

  const href = (p: number) => `/permisos?p=${p}${estadoF ? `&estado=${estadoF}` : ""}${mes ? `&mes=${mes}` : ""}`;

  return (
    <>
      <PageHeader titulo="Permisos" descripcion={esAdmin ? "Solicitudes de permiso: resolución, comunicación y seguimiento." : "Registra solicitudes en representación de los colaboradores y comunica las resoluciones."}>
        <form className="flex flex-wrap items-center gap-2">
          <select name="estado" defaultValue={estadoF ?? ""} className="input" style={{ width: 150 }} aria-label="Estado">
            <option value="">Todos los estados</option>
            {ESTADOS.map((e) => <option key={e} value={e} className="capitalize">{e}</option>)}
          </select>
          <input type="month" name="mes" defaultValue={mes} className="input" style={{ width: 160 }} aria-label="Mes de inicio" />
          <button className="btn">Filtrar</button>
        </form>
        <DialogButton label={<><FilePlus2 size={16} /> Nueva solicitud</>} title="Solicitud de permiso">
          <ActionForm action={crearSolicitudAction} submitLabel="Registrar solicitud">
            <Campo etiqueta="Colaborador">
              <select name="colaborador_id" required className="input">
                <option value="">Selecciona…</option>
                {colabs.map((c) => <option key={c.id} value={c.id}>{c.apellidos}, {c.nombres}</option>)}
              </select>
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Tipo de permiso">
                <select name="tipo" required defaultValue="personal" className="input">
                  {TIPOS_PERMISO.map((t) => <option key={t} value={t}>{TIPO_PERMISO_LABEL[t]}</option>)}
                </select>
              </Campo>
              <Campo etiqueta="Fecha de solicitud"><input type="date" value={hoy} readOnly className="input" /></Campo>
              <Campo etiqueta="Fecha de inicio"><input name="inicio" type="date" required defaultValue={hoy} className="input" /></Campo>
              <Campo etiqueta="Fecha de finalización"><input name="fin" type="date" defaultValue={hoy} className="input" /></Campo>
              <Campo etiqueta="Hora de inicio (si corresponde)"><input name="hora_ini" type="time" className="input" /></Campo>
              <Campo etiqueta="Hora de finalización"><input name="hora_fin" type="time" className="input" /></Campo>
            </div>
            <Campo etiqueta="Motivo"><textarea name="motivo" required minLength={5} maxLength={500} rows={2} className="input" /></Campo>
            <Campo etiqueta="Observaciones"><textarea name="observaciones" maxLength={500} rows={2} className="input" /></Campo>
            <Campo etiqueta="Documento de sustento (cuando corresponda)" ayuda="Imagen (PNG, JPG, WEBP) o PDF, máximo 5 MB.">
              <input name="documento" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="input" style={{ paddingTop: 6 }} />
            </Campo>
            <p className="text-[12px] text-muted">Si indicas horas, el permiso debe ser de un solo día. Si las dejas vacías, es de día(s) completo(s). Si se aprueba, se evita marcar falta en esas fechas.</p>
          </ActionForm>
        </DialogButton>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard titulo="Pendientes de resolución" valor={String(pendientes ?? 0)} icono={Scale} tono="warn" />
        <StatCard titulo="Resoluciones por comunicar" valor={String(porComunicar ?? 0)} icono={BellRing} tono="accent" />
        <StatCard titulo="Permisos aprobados" valor={String(aprobadas ?? 0)} icono={FileCheck2} tono="ok" />
      </div>

      <Seccion titulo={`${total ?? filas.length} solicitud(es)`} sinPadding>
        {filas.length === 0 ? <Vacio texto="No hay solicitudes con esos filtros." /> : (
          <table className="tbl">
            <thead><tr><th>Colaborador</th><th>Tipo</th><th>Periodo</th><th>Motivo</th><th>Estado</th><th>Comunicación</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {filas.map((f) => {
                const abierta = f.estado === "pendiente" || f.estado === "observado";
                const resuelta = ["aprobado", "rechazado", "observado"].includes(f.estado);
                const puedeCancelar = f.estado === "pendiente" || f.estado === "observado" || (f.estado === "aprobado" && esAdmin);
                const cancelaPropia = esAdmin || f.creado_por === user.id;
                return (
                  <tr key={f.id}>
                    <td className="font-semibold">{f.colaborador ? `${f.colaborador.apellidos}, ${f.colaborador.nombres}` : "—"}<span className="block text-[11px] font-normal text-muted">Solicitado {fmtFecha(f.fecha_solicitud)} por {nom.get(f.creado_por) ?? "—"}</span></td>
                    <td>{TIPO_PERMISO_LABEL[f.tipo]}</td>
                    <td className="whitespace-nowrap">{fmtFecha(f.fecha_inicio)}{f.fecha_fin !== f.fecha_inicio && ` – ${fmtFecha(f.fecha_fin)}`}{f.hora_inicio && <span className="block text-[11px] text-muted">{f.hora_inicio.slice(0, 5)}–{f.hora_fin?.slice(0, 5)}</span>}</td>
                    <td className="max-w-[260px]">
                      {f.motivo}
                      {f.observaciones && <span className="block text-[11px] text-muted">{f.observaciones}</span>}
                      {f.documento_path && docs.get(f.documento_path) && (
                        <a href={docs.get(f.documento_path)} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline"><Paperclip size={12} /> Ver sustento</a>
                      )}
                    </td>
                    <td>
                      <Insignia tono={TONO[f.estado]}><span className="capitalize">{f.estado}</span></Insignia>
                      {f.estado === "aprobado" && <span className="block text-[11px] text-muted">{f.con_goce === null ? "Goce: por definir" : f.con_goce ? "Con goce" : "Sin goce"}</span>}
                      {f.resolucion_motivo && <span className="block max-w-[200px] text-[11px] text-muted">{f.resolucion_motivo}</span>}
                      {f.cancelado_motivo && <span className="block max-w-[200px] text-[11px] text-muted">Cancelado: {f.cancelado_motivo}</span>}
                      {f.resuelto_por && <span className="block text-[11px] text-muted">por {nom.get(f.resuelto_por)}</span>}
                    </td>
                    <td className="max-w-[220px] text-[12px]">
                      {f.comunicado_en ? (
                        <span className="text-ok"><CheckCircle2 size={12} className="mr-1 inline" />{f.comunicacion_medio && MEDIO_COMUNICACION_LABEL[f.comunicacion_medio]} · {fmtFechaHora(f.comunicado_en)}
                          <span className="block text-muted">{f.comunicacion_constancia} ({nom.get(f.comunicado_por ?? "")})</span></span>
                      ) : resuelta ? <span className="text-warn">Pendiente de comunicar</span> : <span className="text-muted">—</span>}
                    </td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {esAdmin && abierta && (
                          <DialogButton small label={<><Scale size={14} /> Resolver</>} title="Resolver solicitud de permiso">
                            <ActionForm action={resolverPermisoAction} submitLabel="Registrar resolución" reset={false}>
                              <input type="hidden" name="solicitud_id" value={f.id} />
                              <Campo etiqueta="Resolución">
                                <select name="estado" className="input" defaultValue="aprobado">
                                  <option value="aprobado">Aprobar</option><option value="observado">Observar (requiere aclaración)</option><option value="rechazado">Rechazar</option>
                                </select>
                              </Campo>
                              <Campo etiqueta="Goce de haber (solo si se aprueba)" ayuda="No se asume: déjalo en «por definir» si aún no se decide.">
                                <select name="con_goce" className="input" defaultValue="definir">
                                  <option value="definir">Por definir</option><option value="si">Con goce de haber</option><option value="no">Sin goce de haber</option>
                                </select>
                              </Campo>
                              <Campo etiqueta="Motivo / fundamento" ayuda="Obligatorio al rechazar u observar."><textarea name="motivo" rows={3} maxLength={300} className="input" /></Campo>
                            </ActionForm>
                          </DialogButton>
                        )}
                        {resuelta && !f.comunicado_en && (
                          <DialogButton small variante="btn-primary" label={<><MessageSquareText size={14} /> Comunicar</>} title="Registrar comunicación de la resolución">
                            <ActionForm action={comunicarPermisoAction} submitLabel="Registrar constancia">
                              <input type="hidden" name="solicitud_id" value={f.id} />
                              <Campo etiqueta="Medio de comunicación">
                                <select name="medio" required className="input" defaultValue="presencial">
                                  {MEDIOS_COMUNICACION.map((m) => <option key={m} value={m}>{MEDIO_COMUNICACION_LABEL[m]}</option>)}
                                </select>
                              </Campo>
                              <Campo etiqueta="Constancia de comunicación" ayuda="Ej.: «Se informó a Juan Pérez por WhatsApp el 17/12 a las 10:30».">
                                <textarea name="constancia" required minLength={5} maxLength={300} rows={3} className="input" />
                              </Campo>
                            </ActionForm>
                          </DialogButton>
                        )}
                        {puedeCancelar && cancelaPropia && (
                          <DialogButton small variante="btn-danger" label={<Ban size={14} />} title="Cancelar solicitud">
                            <ActionForm action={cancelarPermisoAction} submitLabel="Cancelar solicitud" variante="btn-danger">
                              <input type="hidden" name="solicitud_id" value={f.id} />
                              <Campo etiqueta="Motivo de la cancelación (obligatorio)"><textarea name="motivo" required minLength={5} maxLength={300} rows={3} className="input" /></Campo>
                              {f.estado === "aprobado" && <p className="text-[12px] text-warn">Al cancelar un permiso aprobado se retira de la asistencia. El registro permanece en el historial.</p>}
                            </ActionForm>
                          </DialogButton>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <Paginador pagina={pagina} total={total ?? 0} porPagina={POR_PAGINA} href={href} />
      </Seccion>
    </>
  );
}
