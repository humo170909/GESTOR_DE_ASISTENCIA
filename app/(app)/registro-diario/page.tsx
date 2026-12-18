import Link from "next/link";
import { Ban, CheckCircle2, FileText, Lock, LockOpen, Paperclip, Pencil, Plus, ShieldCheck } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Seccion, Vacio } from "@/components/ui";
import { IngresosForm } from "@/features/registro/IngresosForm";
import {
  anularGastoAction,
  anularRegistroAction,
  cerrarRegistroAction,
  modificarGastoAction,
  reabrirRegistroAction,
  registrarGastoAction,
} from "@/features/registro/actions";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, fmtFechaHora, hoyLima, mesLima, nombreMes, rangoMes, sumarDias, soles } from "@/lib/time";
import {
  CATEGORIAS_GASTO,
  CATEGORIA_LABEL,
  MEDIOS_INGRESO,
  MEDIO_LABEL,
  METODOS_PAGO,
  METODO_LABEL,
  type Gasto,
  type RegistroDiario,
} from "@/types";

export const metadata = { title: "Registro diario — KRD" };

const TONO_ESTADO = { abierto: "info", cerrado: "ok", anulado: "bad" } as const;
type Opcion = { id: string; nombre: string; rol: string };
type FilaMes = RegistroDiario & { supervisor: { nombre: string } | null; gastos: number };

function FormGasto({ fecha, supervisorId, responsable, motivoObligatorio, g }: {
  fecha: string; supervisorId: string; responsable: string; motivoObligatorio: boolean; g?: Gasto;
}) {
  return (
    <ActionForm action={g ? modificarGastoAction : registrarGastoAction} submitLabel={g ? "Guardar cambios" : "Registrar gasto"} reset={!g}>
      {g ? <input type="hidden" name="gasto_id" value={g.id} /> : (
        <>
          <input type="hidden" name="fecha" value={fecha} />
          <input type="hidden" name="supervisor_id" value={supervisorId} />
        </>
      )}
      <Campo etiqueta="Descripción"><input name="descripcion" required minLength={3} maxLength={200} defaultValue={g?.descripcion} className="input" /></Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo etiqueta="Categoría">
          <select name="categoria" required defaultValue={g?.categoria ?? "otros"} className="input">
            {CATEGORIAS_GASTO.map((c) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Importe (S/)"><input name="importe" type="number" inputMode="decimal" step="0.01" min="0.01" max="9999999" required defaultValue={g?.importe} className="input" /></Campo>
        <Campo etiqueta="Responsable"><input name="responsable" required minLength={2} maxLength={100} defaultValue={g?.responsable ?? responsable} className="input" /></Campo>
        <Campo etiqueta="Método de pago">
          <select name="metodo_pago" defaultValue={g?.metodo_pago ?? "efectivo"} className="input">
            {METODOS_PAGO.map((m) => <option key={m} value={m}>{METODO_LABEL[m]}</option>)}
          </select>
        </Campo>
      </div>
      <Campo etiqueta="N.º de comprobante (opcional)"><input name="comprobante" maxLength={100} defaultValue={g?.comprobante ?? ""} className="input" /></Campo>
      <Campo etiqueta="Observaciones"><textarea name="observaciones" rows={2} maxLength={500} defaultValue={g?.observaciones ?? ""} className="input" /></Campo>
      {!g && (
        <Campo etiqueta="Comprobante adjunto (opcional)" ayuda="Imagen (PNG, JPG, WEBP) o PDF, máximo 5 MB.">
          <input name="archivo" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="input" style={{ paddingTop: 6 }} />
        </Campo>
      )}
      {(g || motivoObligatorio) && (
        <Campo etiqueta="Motivo (obligatorio)"><input name="motivo" required minLength={5} maxLength={300} className="input" /></Campo>
      )}
    </ActionForm>
  );
}

function FormMotivo({ accion, campo, id, etiqueta }: { accion: typeof anularGastoAction; campo: string; id: string; etiqueta: string }) {
  return (
    <ActionForm action={accion} submitLabel={etiqueta} variante="btn-danger">
      <input type="hidden" name={campo} value={id} />
      <Campo etiqueta="Motivo (obligatorio)" ayuda="Queda registrado en la auditoría con el valor anterior.">
        <textarea name="motivo" required minLength={5} maxLength={300} rows={3} className="input" />
      </Campo>
    </ActionForm>
  );
}

export default async function RegistroDiarioPage({ searchParams }: { searchParams: Promise<{ fecha?: string; supervisor?: string; mes?: string }> }) {
  const user = await requireModulo("registro");
  const esAdmin = user.rol === "administrador";
  const sp = await searchParams;
  const hoy = hoyLima();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") && (sp.fecha as string) <= hoy ? (sp.fecha as string) : hoy;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? (sp.mes as string) : fecha.slice(0, 7);

  let opciones: Opcion[] = [];
  if (esAdmin) {
    const { data } = await admin().from("perfiles").select("id,nombre,rol").eq("activo", true).in("rol", ["supervisor", "administrador"]).order("nombre");
    opciones = (data ?? []) as Opcion[];
  }
  const supervisorId = esAdmin ? (opciones.find((o) => o.id === sp.supervisor)?.id ?? opciones.find((o) => o.rol === "supervisor")?.id ?? opciones[0]?.id) : user.id;

  // Registro del día y listado del mes: consultas independientes → en paralelo
  const { desde, hasta } = rangoMes(mes);
  let qm = admin().from("registros_diarios").select("*, supervisor:perfiles!registros_diarios_supervisor_id_fkey(nombre)").gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false });
  if (!esAdmin) qm = qm.eq("supervisor_id", user.id);
  const [{ data: rData }, { data: mData }] = await Promise.all([
    supervisorId
      ? admin().from("registros_diarios").select("*").eq("fecha", fecha).eq("supervisor_id", supervisorId).neq("estado", "anulado").maybeSingle()
      : Promise.resolve({ data: null }),
    qm,
  ]);
  const registro = (rData ?? null) as RegistroDiario | null;

  const filasMes = (mData ?? []) as unknown as FilaMes[];
  const idsMes = filasMes.filter((f) => f.estado !== "anulado").map((f) => f.id);
  const [gastosDia, gastosMes] = await Promise.all([
    registro ? admin().from("gastos").select("*").eq("registro_id", registro.id).order("creado_en") : Promise.resolve({ data: [] as Gasto[] }),
    idsMes.length ? admin().from("gastos").select("registro_id,importe").in("registro_id", idsMes).eq("estado", "activo") : Promise.resolve({ data: [] as { registro_id: string; importe: number }[] }),
  ]);

  let gastos: Gasto[] = [];
  const urls = new Map<string, string>();
  if (registro) {
    gastos = (gastosDia.data ?? []) as Gasto[];
    const rutas = gastos.map((g) => g.comprobante_path).filter((p): p is string => !!p);
    if (rutas.length) {
      const { data: firmadas } = await admin().storage.from("comprobantes").createSignedUrls(rutas, 3600);
      firmadas?.forEach((f) => f.path && f.signedUrl && urls.set(f.path, f.signedUrl));
    }
  }
  const activos = gastos.filter((g) => g.estado === "activo");
  const totalGastos = activos.reduce((s, g) => s + Number(g.importe), 0);
  const totalIngresos = Number(registro?.total_ingresos ?? 0);
  const saldo = totalIngresos - totalGastos;

  const cerrado = registro?.estado === "cerrado";
  // Supervisor: solo hoy o ayer y mientras el registro esté abierto. Administrador: siempre (con motivo si corresponde).
  const ventanaOk = fecha >= sumarDias(hoy, -1);
  const editable = esAdmin || (!cerrado && ventanaOk);
  const motivoObligatorio = esAdmin && !!registro && (cerrado || registro.supervisor_id !== user.id);

  // Historial del mes
  const filas = filasMes;
  const sumaGastos = new Map<string, number>();
  (gastosMes.data ?? []).forEach((g) => sumaGastos.set(g.registro_id, (sumaGastos.get(g.registro_id) ?? 0) + Number(g.importe)));
  const href = (f: string, s?: string) => `/registro-diario?fecha=${f}${esAdmin && s ? `&supervisor=${s}` : ""}`;

  return (
    <>
      <PageHeader titulo="Registro diario" descripcion={esAdmin ? "Ingresos por medio de pago, gastos y cierre diario de cada supervisor." : "Registra los ingresos y gastos del día y presenta el cierre."}>
        <form className="flex flex-wrap items-center gap-2">
          {esAdmin && (
            <select name="supervisor" defaultValue={supervisorId} className="input" style={{ width: 210 }} aria-label="Supervisor">
              {opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre} ({o.rol})</option>)}
            </select>
          )}
          <input type="date" name="fecha" defaultValue={fecha} max={hoy} className="input" style={{ width: 160 }} aria-label="Fecha" />
          <button className="btn">Ver</button>
        </form>
      </PageHeader>

      {!supervisorId && <div className="card card-pad"><Vacio texto="No hay supervisores activos. Crea uno en Usuarios y permisos." /></div>}

      {supervisorId && (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 px-4 py-3 text-[13px]">
            <span className="font-semibold">{fmtFecha(fecha)}</span>
            <Insignia tono={registro ? TONO_ESTADO[registro.estado] : undefined}>{registro ? registro.estado : "sin registro"}</Insignia>
            {registro && <span className="text-muted">Registrado {fmtFechaHora(registro.creado_en)}</span>}
            {cerrado && <span className="flex items-center gap-1 text-ok"><Lock size={14} /> Cerrado {fmtFechaHora(registro?.cerrado_en)}</span>}
            {!esAdmin && !ventanaOk && <span className="text-warn">Solo consulta: el supervisor registra el día de hoy o el anterior.</span>}
          </div>

          <Seccion titulo="Ingresos del día" descripcion="Importe recibido por cada medio de pago. El total se calcula automáticamente.">
            {cerrado && !esAdmin && <p className="mb-3 rounded-lg bg-ok-soft px-3 py-2 text-[13px] text-ok">El cierre ya fue presentado. Solo el administrador puede modificarlo.</p>}
            <IngresosForm
              key={`${registro?.id ?? "nuevo"}-${registro?.actualizado_en ?? ""}-${supervisorId}-${fecha}`}
              fecha={fecha}
              supervisorId={supervisorId}
              valores={{
                yape_tienda: Number(registro?.yape_tienda ?? 0), yape_virtual: Number(registro?.yape_virtual ?? 0),
                plin: Number(registro?.plin ?? 0), tarjeta: Number(registro?.tarjeta ?? 0), efectivo: Number(registro?.efectivo ?? 0),
              }}
              observaciones={registro?.observaciones ?? ""}
              deshabilitado={!editable}
              requiereMotivo={motivoObligatorio}
            />
          </Seccion>

          <Seccion
            titulo="Gastos del día"
            sinPadding
            acciones={editable && (
              <DialogButton label={<><Plus size={16} /> Nuevo gasto</>} title="Nuevo gasto">
                <FormGasto fecha={fecha} supervisorId={supervisorId} responsable={user.nombre} motivoObligatorio={esAdmin && cerrado} />
              </DialogButton>
            )}
          >
            {gastos.length === 0 ? <Vacio texto="No hay gastos registrados para este día." /> : (
              <table className="tbl">
                <thead><tr><th>Descripción</th><th>Categoría</th><th>Responsable</th><th>Pago</th><th>Comprobante</th><th className="num">Importe</th>{esAdmin && <th><span className="sr-only">Acciones</span></th>}</tr></thead>
                <tbody>
                  {gastos.map((g) => {
                    const anulado = g.estado === "anulado";
                    return (
                      <tr key={g.id} style={anulado ? { opacity: 0.55 } : undefined}>
                        <td className="font-semibold" style={anulado ? { textDecoration: "line-through" } : undefined}>
                          {g.descripcion}
                          {g.observaciones && <span className="block text-[12px] font-normal text-muted">{g.observaciones}</span>}
                          {anulado && <span className="block text-[12px] font-normal text-bad">Anulado: {g.anulado_motivo}</span>}
                        </td>
                        <td><Insignia tono="primary">{CATEGORIA_LABEL[g.categoria]}</Insignia></td>
                        <td>{g.responsable}</td>
                        <td>{METODO_LABEL[g.metodo_pago]}</td>
                        <td>
                          {g.comprobante_path && urls.get(g.comprobante_path) ? (
                            <a href={urls.get(g.comprobante_path)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"><Paperclip size={13} /> Ver adjunto</a>
                          ) : g.comprobante ? <span className="inline-flex items-center gap-1"><FileText size={13} /> {g.comprobante}</span> : <span className="text-muted">—</span>}
                        </td>
                        <td className="num font-semibold">{soles(g.importe)}</td>
                        {esAdmin && (
                          <td>
                            {!anulado && (
                              <div className="flex justify-end gap-1.5">
                                <DialogButton small variante="" label={<Pencil size={14} />} title="Modificar gasto">
                                  <FormGasto fecha={fecha} supervisorId={supervisorId} responsable={user.nombre} motivoObligatorio g={g} />
                                </DialogButton>
                                <DialogButton small variante="btn-danger" label={<Ban size={14} />} title="Anular gasto">
                                  <FormMotivo accion={anularGastoAction} campo="gasto_id" id={g.id} etiqueta="Anular gasto" />
                                </DialogButton>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Seccion>

          <Seccion titulo="Cierre diario" descripcion="Saldo resultante = total de ingresos − total de gastos">
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {MEDIOS_INGRESO.map((m) => (
                <div key={m} className="rounded-lg border border-line px-4 py-3">
                  <dt className="text-[12px] text-muted">{MEDIO_LABEL[m]}</dt>
                  <dd className="font-display text-lg font-bold tabular-nums">{soles(registro?.[m] ?? 0)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-primary-soft px-4 py-3"><p className="text-[12px] font-semibold text-primary">Total de ingresos</p><p className="font-display text-xl font-bold tabular-nums">{soles(totalIngresos)}</p></div>
              <div className="rounded-lg bg-bad-soft px-4 py-3"><p className="text-[12px] font-semibold text-bad">Total de gastos</p><p className="font-display text-xl font-bold tabular-nums">{soles(totalGastos)}</p></div>
              <div className={`rounded-lg px-4 py-3 ${saldo >= 0 ? "bg-ok-soft" : "bg-bad-soft"}`}>
                <p className={`text-[12px] font-semibold ${saldo >= 0 ? "text-ok" : "text-bad"}`}>Saldo resultante</p>
                <p className="font-display text-xl font-bold tabular-nums">{soles(saldo)}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {registro && registro.estado === "abierto" && (esAdmin || editable) && (
                <DialogButton label={<><ShieldCheck size={16} /> Presentar cierre del día</>} title="Presentar cierre diario">
                  <ActionForm action={cerrarRegistroAction} submitLabel="Confirmar cierre" reset={false}>
                    <input type="hidden" name="registro_id" value={registro.id} />
                    <p className="text-[13px]">Ingresos <b>{soles(totalIngresos)}</b> − gastos <b>{soles(totalGastos)}</b> = saldo <b>{soles(saldo)}</b>.</p>
                    <p className="text-[13px] text-muted">Después del cierre el registro queda bloqueado: solo el administrador podrá reabrirlo, indicando el motivo.</p>
                  </ActionForm>
                </DialogButton>
              )}
              {!registro && <p className="text-[13px] text-muted">Guarda los ingresos del día para poder presentar el cierre.</p>}
              {esAdmin && registro && cerrado && (
                <DialogButton variante="" label={<><LockOpen size={16} /> Reabrir cierre</>} title="Reabrir cierre">
                  <FormMotivo accion={reabrirRegistroAction} campo="registro_id" id={registro.id} etiqueta="Reabrir registro" />
                </DialogButton>
              )}
              {esAdmin && registro && (
                <DialogButton variante="btn-danger" label={<><Ban size={16} /> Anular registro</>} title="Anular registro diario">
                  <FormMotivo accion={anularRegistroAction} campo="registro_id" id={registro.id} etiqueta="Anular registro" />
                </DialogButton>
              )}
              {cerrado && !esAdmin && <p className="flex items-center gap-1 text-[13px] text-ok"><CheckCircle2 size={16} /> Cierre presentado.</p>}
            </div>
          </Seccion>
        </>
      )}

      <Seccion
        titulo={`${esAdmin ? "Registros" : "Mis registros"} de ${nombreMes(mes)}`}
        sinPadding
        acciones={
          <form className="flex items-center gap-2">
            <input type="hidden" name="fecha" value={fecha} />
            {esAdmin && supervisorId && <input type="hidden" name="supervisor" value={supervisorId} />}
            <input type="month" name="mes" defaultValue={mes} max={mesLima()} className="input" style={{ width: 160 }} aria-label="Mes" />
            <button className="btn">Ver</button>
          </form>
        }
      >
        {filas.length === 0 ? <Vacio texto="No hay registros en este mes." /> : (
          <table className="tbl">
            <thead><tr><th>Fecha</th>{esAdmin && <th>Supervisor</th>}<th className="num">Ingresos</th><th className="num">Gastos</th><th className="num">Saldo</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {filas.map((f) => {
                const g = sumaGastos.get(f.id) ?? 0;
                const anul = f.estado === "anulado";
                return (
                  <tr key={f.id} style={anul ? { opacity: 0.55 } : undefined}>
                    <td className="font-semibold">{fmtFecha(f.fecha)}</td>
                    {esAdmin && <td>{f.supervisor?.nombre ?? "—"}</td>}
                    <td className="num">{soles(f.total_ingresos)}</td>
                    <td className="num">{anul ? "—" : soles(g)}</td>
                    <td className="num font-semibold">{anul ? "—" : soles(Number(f.total_ingresos) - g)}</td>
                    <td><Insignia tono={TONO_ESTADO[f.estado]}>{f.estado}</Insignia>{anul && f.anulado_motivo && <span className="block text-[11px] text-muted">{f.anulado_motivo}</span>}</td>
                    <td className="text-right">{!anul && <Link className="btn btn-sm" href={href(f.fecha, f.supervisor_id)}>Abrir</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Seccion>
    </>
  );
}
