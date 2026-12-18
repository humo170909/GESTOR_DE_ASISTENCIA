import { CalendarPlus, ClipboardEdit, UserCheck, UserMinus, UserX, Clock, CalendarClock } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Seccion, StatCard, Vacio } from "@/components/ui";
import { registrarAsistenciaManualAction, registrarAusenciaAction } from "@/features/rrhh/actions";
import { MarcarAsistencia, TardanzasSinJustificar, type TardanzaPendiente } from "@/features/rrhh/MarcarAsistencia";
import { estadoDeHoy, toleranciaActual } from "@/lib/asistencia/core";
import { requireModulo } from "@/lib/auth/dal";
import { horarioDelDia, PENDIENTE, textoHorario, type VersionHorario } from "@/lib/horarios";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, fmtFechaHora, fmtHora, horaAMinutos, hoyLima, minutosDelDiaLima, sumarDias } from "@/lib/time";
import { MEDIO_COMUNICACION_LABEL, TIPO_PERMISO_LABEL, type Asistencia, type TipoPermiso } from "@/types";

export const metadata = { title: "Asistencia — KRD" };

type Colab = { id: string; nombres: string; apellidos: string; cargo: string; fecha_ingreso: string };
const TONO: Record<string, "ok" | "warn" | "bad" | "info" | "primary" | undefined> = {
  presente: "ok", tarde: "warn", falta: "bad", permiso: "info", descanso: "info", vacaciones: "info", justificado: "primary",
};

export default async function AsistenciaPage({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  const user = await requireModulo("asistencia");
  const esAdmin = user.rol === "administrador";
  const sp = await searchParams;
  const hoy = hoyLima();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") ? (sp.fecha as string) : hoy;

  // Tablero del administrador: se lanza ya (en paralelo con los datos propios) y se espera más abajo
  const tableroAdmin = esAdmin
    ? Promise.all([
        admin().from("colaboradores").select("id,nombres,apellidos,cargo,fecha_ingreso").eq("estado_laboral", "activo").order("apellidos"),
        admin().from("asistencias").select("*").eq("fecha", fecha),
        admin().from("ausencias").select("colaborador_id,tipo").lte("fecha_inicio", fecha).gte("fecha_fin", fecha),
        admin().from("horarios_colaborador").select("*"),
        toleranciaActual(),
      ])
    : null;

  // Colaborador vinculado al usuario actual (marcación y consulta propias)
  const { data: propio } = await admin().from("colaboradores").select("id,nombres").eq("perfil_id", user.id).maybeSingle();

  let panelPropio: React.ReactNode = null;
  if (propio) {
    const desde30 = sumarDias(hoy, -30);
    const [estado, { data: vData }, { data: tData }, { data: jData }, { data: pData }] = await Promise.all([
      estadoDeHoy(propio.id),
      admin().from("horarios_colaborador").select("*").eq("colaborador_id", propio.id),
      admin().from("asistencias").select("id,fecha,entrada,hora_programada_entrada,minutos_tardanza").eq("colaborador_id", propio.id).gt("minutos_tardanza", 0).gte("fecha", desde30).order("fecha", { ascending: false }),
      admin().from("justificaciones_tardanza").select("asistencia_id,estado_revision,observacion_revision").eq("colaborador_id", propio.id).gte("fecha", desde30),
      admin().from("solicitudes_permiso").select("id,tipo,fecha_inicio,fecha_fin,estado,comunicado_en,comunicacion_medio,resolucion_motivo").eq("colaborador_id", propio.id).order("creado_en", { ascending: false }).limit(8),
    ]);
    const versiones = (vData ?? []) as VersionHorario[];
    const hHoy = horarioDelDia(versiones, hoy);
    const justif = new Map((jData ?? []).map((j) => [j.asistencia_id as string, j]));
    const sinJustificar: TardanzaPendiente[] = (tData ?? []).filter((t) => !justif.has(t.id)).map((t) => ({
      asistenciaId: t.id, minutos: t.minutos_tardanza, programada: String(t.hora_programada_entrada).slice(0, 5), hora: fmtHora(t.entrada), fecha: fmtFecha(t.fecha),
    }));
    const permisos = (pData ?? []) as { id: string; tipo: TipoPermiso; fecha_inicio: string; fecha_fin: string; estado: string; comunicado_en: string | null; comunicacion_medio: keyof typeof MEDIO_COMUNICACION_LABEL | null; resolucion_motivo: string | null }[];
    panelPropio = (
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

  // Supervisor / colaborador: solo marcación y consulta propias
  if (!esAdmin) {
    return (
      <>
        <PageHeader titulo="Mi asistencia" descripcion="Registra tu entrada y salida del día." />
        {panelPropio ?? <div className="card card-pad"><Vacio texto="Tu cuenta existe, pero aún no tiene ficha de colaborador. El administrador debe registrarte en Colaboradores y elegir tu usuario en «Usuario asignado»; después podrás marcar entrada y salida." /></div>}
      </>
    );
  }

  // ───────── Administrador: tablero general ─────────
  const [{ data: cData }, { data: aData }, { data: uData }, { data: vData }, tolerancia] = await tableroAdmin!;
  const colabs = (cData ?? []) as Colab[];
  const versiones = (vData ?? []) as VersionHorario[];
  const asist = new Map(((aData ?? []) as Asistencia[]).map((a) => [a.colaborador_id, a]));
  const aus = new Map((uData ?? []).map((a) => [a.colaborador_id as string, a.tipo as string]));
  const ids = [...asist.values()].map((a) => a.id);
  const { data: jData } = ids.length ? await admin().from("justificaciones_tardanza").select("asistencia_id,estado_revision").in("asistencia_id", ids) : { data: [] };
  const justif = new Map((jData ?? []).map((j) => [j.asistencia_id as string, j.estado_revision as string]));
  const ahoraMin = minutosDelDiaLima();

  const filas = colabs.filter((c) => fecha >= c.fecha_ingreso).map((c) => {
    const a = asist.get(c.id);
    const h = horarioDelDia(versiones.filter((v) => v.colaborador_id === c.id), fecha);
    let etiqueta: string;
    let tono: (typeof TONO)[string];
    if (a?.entrada) { etiqueta = (a.minutos_tardanza ?? 0) > 0 ? "Tarde" : "Presente"; tono = (a.minutos_tardanza ?? 0) > 0 ? "warn" : "ok"; }
    else if (a && a.estado !== "falta") { etiqueta = a.estado; tono = TONO[a.estado]; }
    else if (aus.has(c.id)) { etiqueta = aus.get(c.id)!; tono = "info"; }
    else if (h.estado === "pendiente") { etiqueta = "Horario pendiente"; tono = undefined; } // no se evalúa sin horario
    else if (h.estado === "descanso") { etiqueta = "Descanso"; tono = undefined; }
    else if (fecha > hoy) { etiqueta = "—"; tono = undefined; }
    else if (fecha === hoy && ahoraMin <= horaAMinutos(h.entrada) + (tolerancia ?? 0)) { etiqueta = "Pendiente"; tono = undefined; }
    else { etiqueta = "Ausente"; tono = "bad"; }
    return { c, a, h, etiqueta, tono };
  });
  const programados = filas.filter((f) => f.h.estado === "laborable").length;
  const presentes = filas.filter((f) => f.a?.entrada).length;
  const tardes = filas.filter((f) => (f.a?.minutos_tardanza ?? 0) > 0).length;
  const ausentes = filas.filter((f) => f.etiqueta === "Ausente").length;
  const permisos = filas.filter((f) => ["permiso", "descanso", "vacaciones", "justificado", "justificacion"].includes(f.etiqueta.toLowerCase())).length;

  const [{ data: recientes }] = await Promise.all([
    admin().from("ausencias").select("id,tipo,fecha_inicio,fecha_fin,motivo,colaborador:colaboradores(nombres,apellidos)").order("creado_en", { ascending: false }).limit(10)
  ]);
  const selector = (
    <>
      <option value="">Selecciona…</option>
      {colabs.map((c) => <option key={c.id} value={c.id}>{c.apellidos}, {c.nombres}</option>)}
    </>
  );

  return (
    <>
      <PageHeader titulo="Control de asistencia" descripcion="Entradas, salidas, ausencias y descansos. Los permisos se gestionan en su módulo.">
        <DialogButton variante="" label={<><CalendarPlus size={16} /> Descanso / vacaciones</>} title="Registrar descanso, vacaciones o justificación">
          <ActionForm action={registrarAusenciaAction} submitLabel="Registrar">
            <Campo etiqueta="Colaborador"><select name="colaborador_id" required className="input">{selector}</select></Campo>
            <Campo etiqueta="Tipo">
              <select name="tipo" className="input" defaultValue="descanso">
                <option value="descanso">Descanso</option><option value="vacaciones">Vacaciones</option><option value="justificacion">Justificación</option>
              </select>
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Desde"><input name="fecha_inicio" type="date" required defaultValue={hoy} className="input" /></Campo>
              <Campo etiqueta="Hasta"><input name="fecha_fin" type="date" defaultValue={hoy} className="input" /></Campo>
            </div>
            <Campo etiqueta="Motivo"><textarea name="motivo" rows={2} maxLength={300} className="input" /></Campo>
          </ActionForm>
        </DialogButton>
        <DialogButton label={<><ClipboardEdit size={16} /> Registro manual</>} title="Registrar o corregir asistencia">
          <ActionForm action={registrarAsistenciaManualAction} submitLabel="Guardar asistencia">
            <Campo etiqueta="Colaborador"><select name="colaborador_id" required className="input">{selector}</select></Campo>
            <div className="grid gap-4 sm:grid-cols-3">
              <Campo etiqueta="Fecha"><input name="fecha" type="date" required defaultValue={fecha} max={hoy} className="input" /></Campo>
              <Campo etiqueta="Entrada"><input name="entrada" type="time" className="input" /></Campo>
              <Campo etiqueta="Salida"><input name="salida" type="time" className="input" /></Campo>
            </div>
            <Campo etiqueta="Estado">
              <select name="estado" className="input" defaultValue="presente">
                <option value="presente">Presente</option><option value="falta">Falta</option><option value="justificado">Justificado</option>
                <option value="permiso">Permiso</option><option value="descanso">Descanso</option><option value="vacaciones">Vacaciones</option>
              </select>
            </Campo>
            <Campo etiqueta="Observación / motivo"><textarea name="observacion" rows={2} maxLength={300} className="input" /></Campo>
            <p className="text-[12px] text-muted">La tardanza se calcula con el horario del colaborador y la tolerancia configurada; sin horario o sin tolerancia no se evalúa. El cambio queda en auditoría con el valor anterior.</p>
          </ActionForm>
        </DialogButton>
      </PageHeader>

      {tolerancia === null && (
        <p role="alert" className="rounded-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">La tolerancia de tardanza aún no está configurada (Configuración): las entradas se registran sin evaluar puntualidad.</p>
      )}

      {panelPropio}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard titulo="Presentes" valor={String(presentes)} icono={UserCheck} tono="ok" detalle={`de ${programados} programados`} />
        <StatCard titulo="Tardanzas" valor={String(tardes)} icono={Clock} tono="warn" />
        <StatCard titulo="Ausentes" valor={String(ausentes)} icono={UserX} tono="bad" />
        <StatCard titulo="Permisos / descansos" valor={String(permisos)} icono={UserMinus} tono="accent" />
      </div>

      <Seccion
        titulo={`Asistencia del ${fmtFecha(fecha)}`}
        sinPadding
        acciones={
          <form className="flex items-center gap-2">
            <input type="date" name="fecha" defaultValue={fecha} className="input" style={{ width: 160 }} />
            <button className="btn">Ver</button>
          </form>
        }
      >
        {filas.length === 0 ? <Vacio texto="No hay colaboradores activos para esta fecha." /> : (
          <table className="tbl">
            <thead>
              <tr><th>Colaborador</th><th>Horario</th><th>Entrada</th><th>Salida</th><th className="num">Tardanza</th><th>Justificación</th><th>Origen</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {filas.map(({ c, a, h, etiqueta, tono }) => (
                <tr key={c.id}>
                  <td className="font-semibold">{c.apellidos}, {c.nombres}<br /><span className="text-[12px] font-normal text-muted">{c.cargo}</span></td>
                  <td className="text-[12px]">{h.estado === "pendiente" ? <span className="text-warn">{PENDIENTE}</span> : textoHorario(h)}</td>
                  <td>{fmtHora(a?.entrada)}</td>
                  <td>{fmtHora(a?.salida)}{a && a.minutos_salida_anticipada > 0 && <span className="ml-1 text-[11px] text-warn">(−{a.minutos_salida_anticipada}m)</span>}</td>
                  <td className="num">{a && a.minutos_tardanza > 0 ? `${a.minutos_tardanza} min` : "—"}</td>
                  <td>{a && a.minutos_tardanza > 0 ? (justif.has(a.id) ? <Insignia tono={justif.get(a.id) === "observada" ? "warn" : justif.get(a.id) === "revisada" ? "ok" : "info"}>{justif.get(a.id)}</Insignia> : <Insignia tono="bad">Sin justificar</Insignia>) : "—"}</td>
                  <td className="capitalize">{a?.origen ?? "—"}</td>
                  <td><Insignia tono={tono}><span className="capitalize">{etiqueta}</span></Insignia></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Seccion>

      <div className="grid gap-6">
        <Seccion titulo="Descansos, vacaciones y permisos aprobados" sinPadding>
          {(recientes ?? []).length === 0 ? <Vacio texto="Sin registros." /> : (
            <table className="tbl">
              <thead><tr><th>Colaborador</th><th>Tipo</th><th>Periodo</th><th>Motivo</th></tr></thead>
              <tbody>
                {(recientes ?? []).map((r) => {
                  const col = r.colaborador as unknown as { nombres: string; apellidos: string } | null;
                  return (
                    <tr key={r.id}>
                      <td>{col ? `${col.apellidos}, ${col.nombres}` : "—"}</td>
                      <td className="capitalize">{r.tipo}</td>
                      <td>{fmtFecha(r.fecha_inicio)}{r.fecha_fin !== r.fecha_inicio && ` – ${fmtFecha(r.fecha_fin)}`}</td>
                      <td className="text-muted">{r.motivo ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Seccion>

      </div>
    </>
  );
}
