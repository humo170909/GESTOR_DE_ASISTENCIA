import Link from "next/link";
import { CalendarDays, Moon, UserCheck } from "lucide-react";
import { Insignia, PageHeader, Seccion, Vacio } from "@/components/ui";
import { HorarioForm } from "@/features/horarios/HorarioForm";
import { requireModulo } from "@/lib/auth/dal";
import { DIAS_CORTOS, horarioDelDia, PENDIENTE, textoDias, textoHorario, versionEfectiva, type HorarioDia, type VersionHorario } from "@/lib/horarios";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, fmtFechaHora, hoyLima, inicioSemana, isoDiaSemana, nombreMes, rangoMes, sumarDias } from "@/lib/time";

export const metadata = { title: "Horarios — KRD" };

type Colab = { id: string; nombres: string; apellidos: string; perfil_id: string | null };
type Aus = { colaborador_id: string; tipo: string; fecha_inicio: string; fecha_fin: string };

function Celda({ h, ausencia }: { h: HorarioDia; ausencia?: string }) {
  if (ausencia) return <span className="badge badge-info capitalize">{ausencia}</span>;
  if (h.estado === "pendiente") return <span className="text-[11px] text-warn">Pendiente</span>;
  if (h.estado === "descanso") return <span className="badge">Descanso</span>;
  return (
    <span className="text-[12px] tabular-nums">
      {h.entrada}–{h.salida}
      {h.descansoInicio && h.descansoFin && <span className="block text-[10px] text-muted">pausa {h.descansoInicio}–{h.descansoFin}</span>}
    </span>
  );
}

export default async function HorariosPage({ searchParams }: { searchParams: Promise<{ colaborador?: string; vista?: string; fecha?: string }> }) {
  const user = await requireModulo("horarios");
  const esStaff = user.rol !== "colaborador";
  const esSupervisora = user.rol === "supervisor";
  const sp = await searchParams;
  const hoy = hoyLima();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") ? (sp.fecha as string) : hoy;
  const vista = sp.vista === "mes" ? "mes" : "semana";

  // Colaboradores visibles: el personal activo (staff) o solo el propio (colaborador)
  let q = admin().from("colaboradores").select("id,nombres,apellidos,perfil_id").eq("estado_laboral", "activo").order("apellidos");
  if (!esStaff) q = q.eq("perfil_id", user.id);
  const { data: cData } = await q;
  const colabs = (cData ?? []) as Colab[];
  const propio = colabs.find((c) => c.perfil_id === user.id) ?? null;
  const ids = colabs.map((c) => c.id);

  const { data: vData } = ids.length
    ? await admin().from("horarios_colaborador").select("*").in("colaborador_id", ids).order("creado_en", { ascending: false })
    : { data: [] };
  const versiones = (vData ?? []) as VersionHorario[];
  const porColab = (id: string) => versiones.filter((v) => v.colaborador_id === id);

  // Rango visible (semana o mes) y ausencias/permisos aprobados que lo cruzan
  const mesRef = fecha.slice(0, 7);
  const { desde: mesIni, hasta: mesFin } = rangoMes(mesRef);
  const semIni = inicioSemana(fecha);
  const rIni = vista === "semana" ? semIni : mesIni;
  const rFin = vista === "semana" ? sumarDias(semIni, 6) : mesFin;
  const { data: aData } = ids.length
    ? await admin().from("ausencias").select("colaborador_id,tipo,fecha_inicio,fecha_fin").in("colaborador_id", ids).lte("fecha_inicio", rFin).gte("fecha_fin", rIni)
    : { data: [] };
  const ausencias = (aData ?? []) as Aus[];
  const ausDe = (id: string, f: string) => ausencias.find((a) => a.colaborador_id === id && a.fecha_inicio <= f && a.fecha_fin >= f)?.tipo;

  const sel = colabs.find((c) => c.id === sp.colaborador) ?? propio ?? colabs[0] ?? null;
  const nombre = (c: Colab) => `${c.apellidos}, ${c.nombres}`;
  const dias7 = Array.from({ length: 7 }, (_, i) => sumarDias(semIni, i));

  // Mes: cuadrícula con relleno inicial
  const offset = isoDiaSemana(mesIni) - 1;
  const nDias = Number(mesFin.slice(8, 10));
  const celdasMes = [...Array.from({ length: offset }, () => null), ...Array.from({ length: nDias }, (_, i) => `${mesRef}-${String(i + 1).padStart(2, "0")}`)];

  const href = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams({ vista, fecha, ...(sel ? { colaborador: sel.id } : {}), ...(p as Record<string, string>) });
    return `/horarios?${u.toString()}`;
  };

  // Historial de cambios (staff)
  let historial: (VersionHorario & { autor?: string })[] = [];
  if (esStaff) {
    const filas = versiones.slice(0, 40);
    const autores = [...new Set(filas.map((v) => v.creado_por).filter(Boolean))] as string[];
    const { data: pf } = autores.length ? await admin().from("perfiles").select("id,nombre").in("id", autores) : { data: [] };
    const nom = new Map((pf ?? []).map((p) => [p.id as string, p.nombre as string]));
    historial = filas.map((v) => ({ ...v, autor: v.creado_por ? nom.get(v.creado_por) : undefined }));
  }
  const colabPorId = new Map(colabs.map((c) => [c.id, c]));
  const opciones = colabs.map((c) => ({ id: c.id, nombre: nombre(c) }));

  return (
    <>
      <PageHeader
        titulo={esStaff ? "Horarios del personal" : "Mi horario"}
        descripcion={esStaff ? "Cada colaborador tiene su propio horario. Los cambios se guardan como nuevas versiones con motivo y quedan en el historial." : "Consulta de tu horario de trabajo."}
      >
        {esStaff && (
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="vista" value={vista} />
            <select name="colaborador" defaultValue={sel?.id ?? ""} className="input" style={{ width: 220 }} aria-label="Colaborador">
              {colabs.map((c) => <option key={c.id} value={c.id}>{nombre(c)}</option>)}
            </select>
            <input type="date" name="fecha" defaultValue={fecha} className="input" style={{ width: 160 }} aria-label="Fecha de referencia" />
            <button className="btn">Ver</button>
          </form>
        )}
        {esStaff && colabs.length > 0 && <HorarioForm colaboradores={opciones} versiones={versiones} hoy={hoy} esSupervisora={esSupervisora} usuario={user.nombre} />}
      </PageHeader>

      {colabs.length === 0 && <div className="card card-pad"><Vacio texto={esStaff ? "No hay colaboradores activos. El administrador debe registrarlos primero." : "Tu usuario aún no está asociado a un colaborador."} /></div>}

      {propio && esStaff && (
        <Seccion titulo="Mi horario" descripcion="Tu propio horario (como colaboradora)" acciones={<UserCheck size={16} className="text-primary" />}>
          {(() => {
            const v = versionEfectiva(porColab(propio.id).filter((x) => !x.solo_fecha), hoy);
            return v ? (
              <p>Regular: <b>{v.hora_entrada?.slice(0, 5)}–{v.hora_salida?.slice(0, 5)}</b> · {textoDias(v.dias_laborables)}{v.descanso_inicio && ` · descanso ${v.descanso_inicio.slice(0, 5)}–${v.descanso_fin?.slice(0, 5)}`}</p>
            ) : <p className="text-warn">{PENDIENTE}</p>;
          })()}
        </Seccion>
      )}

      {colabs.length > 0 && (
        <Seccion
          titulo={vista === "semana" ? `Semana del ${fmtFecha(semIni)}` : `Calendario de ${nombreMes(mesRef)}`}
          descripcion="Descansos y permisos aprobados incluidos. Sin horario configurado se muestra como pendiente."
          sinPadding
          acciones={
            <div className="flex gap-2">
              <Link className={`btn btn-sm ${vista === "semana" ? "btn-primary" : ""}`} href={href({ vista: "semana" })}>Semana</Link>
              <Link className={`btn btn-sm ${vista === "mes" ? "btn-primary" : ""}`} href={href({ vista: "mes" })}>Mes</Link>
              <Link className="btn btn-sm" href={href({ fecha: sumarDias(vista === "semana" ? semIni : mesIni, vista === "semana" ? -7 : -1) })}>←</Link>
              <Link className="btn btn-sm" href={href({ fecha: sumarDias(vista === "semana" ? semIni : mesFin, vista === "semana" ? 7 : 1) })}>→</Link>
            </div>
          }
        >
          {vista === "semana" ? (
            <table className="tbl">
              <thead>
                <tr><th>Colaborador</th>{dias7.map((d, i) => <th key={d} className={d === hoy ? "text-primary" : ""}>{DIAS_CORTOS[i]} {d.slice(8)}</th>)}</tr>
              </thead>
              <tbody>
                {colabs.map((c) => (
                  <tr key={c.id}>
                    <td className="font-semibold">{nombre(c)}</td>
                    {dias7.map((d) => <td key={d}><Celda h={horarioDelDia(porColab(c.id), d)} ausencia={ausDe(c.id, d)} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : sel ? (
            <div className="p-4">
              <p className="mb-3 flex items-center gap-2 font-semibold"><CalendarDays size={16} /> {nombre(sel)}</p>
              {/* Celular: agenda del mes (un renglón por día) */}
              <ul className="grid gap-1.5 sm:hidden">
                {celdasMes.filter((d): d is string => d !== null).map((d) => (
                  <li key={d} className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${d === hoy ? "border-primary bg-primary-soft" : "border-line"}`}>
                    <span className="text-[13px] font-semibold">{DIAS_CORTOS[isoDiaSemana(d) - 1]} {Number(d.slice(8))}</span>
                    <Celda h={horarioDelDia(porColab(sel.id), d)} ausencia={ausDe(sel.id, d)} />
                  </li>
                ))}
              </ul>
              {/* Tablet y escritorio: cuadrícula semanal */}
              <div className="hidden grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted sm:grid">{DIAS_CORTOS.map((d) => <div key={d}>{d}</div>)}</div>
              <div className="mt-1 hidden grid-cols-7 gap-1 sm:grid">
                {celdasMes.map((d, i) => d === null ? <div key={`v${i}`} /> : (
                  <div key={d} className={`min-h-16 rounded-lg border p-1.5 ${d === hoy ? "border-primary bg-primary-soft" : "border-line"}`}>
                    <p className="text-[11px] text-muted">{Number(d.slice(8))}</p>
                    <Celda h={horarioDelDia(porColab(sel.id), d)} ausencia={ausDe(sel.id, d)} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </Seccion>
      )}

      {esStaff && colabs.length > 0 && (
        <Seccion titulo="Horario vigente por colaborador" sinPadding>
          <table className="tbl">
            <thead><tr><th>Colaborador</th><th>Horario regular</th><th>Días laborables</th><th>Descanso</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {colabs.map((c) => {
                const v = versionEfectiva(porColab(c.id).filter((x) => !x.solo_fecha), hoy);
                return (
                  <tr key={c.id}>
                    <td className="font-semibold">{nombre(c)}{c.id === propio?.id && <Insignia tono="primary">Yo</Insignia>}</td>
                    <td>{v && !v.es_descanso ? `${v.hora_entrada?.slice(0, 5)}–${v.hora_salida?.slice(0, 5)}` : <span className="text-warn">{PENDIENTE}</span>}</td>
                    <td>{v ? textoDias(v.dias_laborables) : "—"}</td>
                    <td>{v?.descanso_inicio ? `${v.descanso_inicio.slice(0, 5)}–${v.descanso_fin?.slice(0, 5)}` : "—"}</td>
                    <td className="text-right">
                      <HorarioForm colaboradores={opciones} versiones={porColab(c.id)} hoy={hoy} colaboradorFijo={c.id} etiqueta={v ? "Modificar" : "Asignar"} pequeño esSupervisora={esSupervisora} usuario={user.nombre} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Seccion>
      )}

      {esStaff && (
        <Seccion titulo="Historial de cambios de horario" descripcion="Cada cambio es una versión nueva; nada se sobrescribe." sinPadding>
          {historial.length === 0 ? <Vacio texto="Aún no hay horarios registrados." /> : (
            <table className="tbl">
              <thead><tr><th>Registrado</th><th>Colaborador</th><th>Tipo</th><th>Horario</th><th>Desde</th><th>Motivo</th><th>Por</th></tr></thead>
              <tbody>
                {historial.map((v) => {
                  const c = colabPorId.get(v.colaborador_id);
                  return (
                    <tr key={v.id}>
                      <td className="whitespace-nowrap">{fmtFechaHora(v.creado_en)}</td>
                      <td>{c ? nombre(c) : "—"}</td>
                      <td>{v.es_descanso ? <Insignia><Moon size={11} /> Descanso</Insignia> : v.solo_fecha ? <Insignia tono="info">Solo ese día</Insignia> : <Insignia tono="primary">Regular</Insignia>}</td>
                      <td>{v.es_descanso ? "—" : `${v.hora_entrada?.slice(0, 5)}–${v.hora_salida?.slice(0, 5)}${v.dias_laborables ? ` · ${textoDias(v.dias_laborables)}` : ""}`}</td>
                      <td>{fmtFecha(v.vigente_desde)}</td>
                      <td className="max-w-[240px] text-muted">{v.motivo ?? "—"}</td>
                      <td>{v.autor ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Seccion>
      )}

      {!esStaff && propio && (
        <Seccion titulo="Mi semana" sinPadding>
          <table className="tbl">
            <thead><tr>{dias7.map((d, i) => <th key={d}>{DIAS_CORTOS[i]} {d.slice(8)}</th>)}</tr></thead>
            <tbody><tr>{dias7.map((d) => <td key={d}><Celda h={horarioDelDia(porColab(propio.id), d)} ausencia={ausDe(propio.id, d)} /></td>)}</tr></tbody>
          </table>
          <p className="px-4 pb-4 pt-2 text-[12px] text-muted">Hoy: {textoHorario(horarioDelDia(porColab(propio.id), hoy))}</p>
        </Seccion>
      )}
    </>
  );
}
