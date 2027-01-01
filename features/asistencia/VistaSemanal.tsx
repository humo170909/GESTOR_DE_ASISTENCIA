"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Seccion, Vacio } from "@/components/ui";
import { CampoBusqueda } from "@/components/ui/CampoBusqueda";
import { PaginadorLocal } from "@/components/ui/PaginadorLocal";
import { ModificarAsistencia, type Editor, type Seleccion } from "@/features/asistencia/ModificarAsistencia";
import { ESTADOS } from "@/lib/asistencia/estados";
import { cumpleFiltro, FILTRO_LABEL, FILTROS, totalizar, type Dia, type Filtro, type Indicadores } from "@/lib/asistencia/puntualidad";
import { DIAS_CORTOS } from "@/lib/horarios";
import { coincide } from "@/lib/texto";
import { fmtFecha, fmtHora, mesAnterior, mesSiguiente } from "@/lib/time";

export type FilaSemanal = {
  id: string; nombre: string; busqueda: string; dni: string; cargo: string; area: string; propio: boolean; fechaIngreso: string; dias: Dia[];
};

const POR_PAGINA = 20;
const COLOR = {
  verde: "bg-ok-soft text-ok", amarillo: "bg-warn-soft text-warn", rojo: "bg-bad-soft text-bad",
  azul: "bg-accent-soft text-accent", gris: "bg-surface-2 text-muted",
};

/** Color y texto de la celda. La falta y la tardanza tienen prioridad sobre el resto. */
function celda(d: Dia | undefined): { color: string; texto: string; nota?: string; titulo: string } {
  if (!d) return { color: COLOR.gris, texto: "—", titulo: "Sin datos" };
  const e = d.estados;
  const titulo = e.map((x) => ESTADOS[x].texto).join(", ");
  if (d.falta) return { color: COLOR.rojo, texto: "Falta", titulo };
  if (d.minutosTardanza > 0) {
    const justificada = !!d.justificacion && d.justificacion.estado_revision !== "observada";
    return {
      color: justificada ? "border border-dashed border-warn text-warn" : COLOR.amarillo,
      texto: `${d.minutosTardanza} min`, nota: justificada ? "Justificada" : "Sin justif.", titulo: `${titulo} (${justificada ? "justificada" : "no justificada"})`,
    };
  }
  if (e.includes("puntual")) return { color: COLOR.verde, texto: fmtHora(d.entrada), nota: "Puntual", titulo };
  if (e.includes("permiso")) return { color: COLOR.azul, texto: "Permiso", titulo };
  if (e.includes("vacaciones")) return { color: COLOR.azul, texto: "Vacac.", titulo };
  if (e.includes("justificacion")) return { color: COLOR.azul, texto: "Justif.", titulo };
  if (d.entrada) return { color: COLOR.gris, texto: fmtHora(d.entrada), nota: "Sin evaluar", titulo };
  if (e.includes("descanso")) return { color: COLOR.gris, texto: "Descanso", titulo };
  if (d.futuro) return { color: COLOR.gris, texto: "—", titulo: "Fecha futura" };
  if (e.includes("sin_horario")) return { color: COLOR.gris, texto: "S/horario", titulo };
  return { color: COLOR.gris, texto: "Pendiente", titulo };
}

function Resumen({ titulo, i }: { titulo: string; i: Indicadores }) {
  const datos: [string, string | number][] = [
    ["Asistencias", i.asistidos], ["Tardanzas", i.tardanzas], ["Min. tarde", i.minutosTardanza], ["Faltas", i.faltas],
    ["Permisos", i.permisos], ["Puntualidad", i.porcentaje === null ? "Sin datos" : `${i.porcentaje}%`],
  ];
  return (
    <div className="card p-3.5">
      <h3 className="mb-2 text-[13px] font-bold">{titulo}</h3>
      <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {datos.map(([k, v]) => (
          <div key={k}><dt className="text-[11px] text-muted">{k}</dt><dd className="font-display text-base font-bold tabular-nums">{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export function VistaSemanal({
  filas, semanas, mes, mesMaximo, semanaInicial, nombreDelMes, editor,
}: {
  filas: FilaSemanal[];
  semanas: string[][];
  mes: string;
  mesMaximo: string;
  semanaInicial: number;
  nombreDelMes: string;
  editor: Editor;
}) {
  const [semana, setSemana] = useState(semanaInicial);
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState<Filtro>("todos");
  const [cargo, setCargo] = useState("");
  const [area, setArea] = useState("");
  const [pagina, setPagina] = useState(1);
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const consulta = useDeferredValue(q);

  const fechas = semanas[semana];
  const enMes = (d: Dia) => d.fecha.startsWith(mes);
  const deSemana = (f: FilaSemanal) => f.dias.filter((d) => d.fecha >= fechas[0] && d.fecha <= fechas[6]);
  const visibles = filas
    .filter((f) => coincide(f.busqueda, consulta) && (!cargo || f.cargo === cargo) && (!area || f.area === area))
    .map((f) => ({ f, dias: deSemana(f) }))
    .map((x) => ({ ...x, i: totalizar(x.dias) }))
    .filter((x) => cumpleFiltro(x.i, estado));
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA));
  const actual = Math.min(pagina, paginas);

  const opciones = (k: "cargo" | "area") => [...new Set(filas.map((f) => f[k]))].sort((a, b) => a.localeCompare(b));
  const irSemana = (n: number) => {
    setSemana(n);
    const p = new URLSearchParams(window.location.search);
    p.set("mes", mes);
    p.set("semana", String(n + 1));
    window.history.replaceState(null, "", `${window.location.pathname}?${p}`);
  };
  const al = <T,>(fijar: (v: T) => void) => (v: T) => { fijar(v); setPagina(1); };
  const selector = (etiqueta: string, valor: string, fijar: (v: string) => void, k: "cargo" | "area") => (
    <label className="block">
      <span className="label">{etiqueta}</span>
      <select className="input" value={valor} onChange={(e) => al(fijar)(e.target.value)}>
        <option value="">Todos</option>
        {opciones(k).map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <Seccion titulo="Clasificación semanal" descripcion="Semanas de lunes a domingo. Pulsa un día para ver el detalle o modificarlo.">
        <div className="grid gap-3">
          <CampoBusqueda id="buscar-asistencia" valor={q} alCambiar={al(setQ)} placeholder="Nombre, apellido o DNI" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <form action="/asistencia" className="flex items-end gap-2">
              <input type="hidden" name="vista" value="semana" />
              <label className="block min-w-0 flex-1">
                <span className="label">Mes y año</span>
                <input key={mes} type="month" name="mes" defaultValue={mes} max={mesMaximo} required className="input" />
              </label>
              <button className="btn">Ver</button>
            </form>
            <label className="block">
              <span className="label">Estado (en la semana)</span>
              <select className="input" value={estado} onChange={(e) => al(setEstado)(e.target.value as Filtro)}>
                {FILTROS.map((o) => <option key={o} value={o}>{FILTRO_LABEL[o]}</option>)}
              </select>
            </label>
            {selector("Cargo", cargo, setCargo, "cargo")}
            {selector("Área", area, setArea, "area")}
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Semanas del mes">
            {semana === 0
              ? <Link className="btn btn-sm" href={`/asistencia?vista=semana&mes=${mesAnterior(mes)}&semana=6`} aria-label="Semana anterior"><ChevronLeft size={14} /></Link>
              : <button type="button" className="btn btn-sm" onClick={() => irSemana(semana - 1)} aria-label="Semana anterior"><ChevronLeft size={14} /></button>}
            {semanas.map((s, i) => (
              <button key={s[0]} type="button" className={`btn btn-sm ${i === semana ? "btn-primary" : ""}`} aria-pressed={i === semana} onClick={() => irSemana(i)}>
                Semana {i + 1} <span className="font-normal">{s[0].slice(8)}–{s[6].slice(8)}</span>
              </button>
            ))}
            {semana === semanas.length - 1
              ? mes < mesMaximo && <Link className="btn btn-sm" href={`/asistencia?vista=semana&mes=${mesSiguiente(mes)}&semana=1`} aria-label="Semana siguiente"><ChevronRight size={14} /></Link>
              : <button type="button" className="btn btn-sm" onClick={() => irSemana(semana + 1)} aria-label="Semana siguiente"><ChevronRight size={14} /></button>}
          </div>
        </div>
      </Seccion>

      <div className="grid gap-3 xl:grid-cols-2">
        <Resumen titulo={`Resumen semanal · ${fmtFecha(fechas[0])} al ${fmtFecha(fechas[6])}`} i={totalizar(visibles.flatMap((x) => x.dias))} />
        <Resumen titulo={`Resumen mensual · ${nombreDelMes}`} i={totalizar(visibles.flatMap((x) => x.f.dias.filter(enMes)))} />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[11px] text-muted">
          <span role="status">{visibles.length} de {filas.length} colaboradores</span>
          {([["Puntual", COLOR.verde], ["Tardanza", COLOR.amarillo], ["Tardanza justificada", "border border-dashed border-warn"], ["Falta", COLOR.rojo], ["Permiso / vacaciones / justificado", COLOR.azul], ["Descanso o no programado", COLOR.gris]] as const).map(([t, c]) => (
            <span key={t} className="inline-flex items-center gap-1"><i className={`h-3 w-3 rounded-sm ${c}`} /> {t}</span>
          ))}
        </div>
        {visibles.length === 0 ? <Vacio texto="No se encontraron colaboradores" /> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="bg-surface-2 text-[11px] uppercase text-muted">
                  <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2">Colaborador</th>
                  <th className="hidden px-2 py-2 xl:table-cell">DNI</th>
                  <th className="hidden px-2 py-2 xl:table-cell">Cargo</th>
                  {fechas.map((f, i) => (
                    <th key={f} className={`px-1 py-2 text-center ${f === editor.hoy ? "text-primary" : ""} ${f.startsWith(mes) ? "" : "opacity-70"}`}>{DIAS_CORTOS[i]} {f.slice(8)}</th>
                  ))}
                  <th className="px-2 py-2 text-center">Asist.</th>
                  <th className="px-2 py-2 text-center">Tard.</th>
                  <th className="px-2 py-2 text-center">Faltas</th>
                </tr>
              </thead>
              <tbody>
                {visibles.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA).map(({ f, dias, i }) => (
                  <tr key={f.id} className="border-t border-line">
                    <th scope="row" className="sticky left-0 z-10 max-w-[150px] bg-surface px-3 py-1.5 font-semibold sm:max-w-none">
                      {f.nombre}
                      <span className="block text-[10px] font-normal text-muted xl:hidden">{f.cargo} · {f.dni}</span>
                    </th>
                    <td className="hidden px-2 font-mono text-[11px] xl:table-cell">{f.dni}</td>
                    <td className="hidden px-2 xl:table-cell">{f.cargo}</td>
                    {fechas.map((fecha) => {
                      const d = dias.find((x) => x.fecha === fecha);
                      const c = celda(d);
                      const clase = `flex h-11 w-full min-w-[68px] flex-col items-center justify-center rounded-md px-1 leading-tight ${c.color} ${fecha.startsWith(mes) ? "" : "opacity-70"}`;
                      const contenido = <><b className="tabular-nums">{c.texto}</b>{c.nota && <span className="text-[9px]">{c.nota}</span>}</>;
                      return (
                        <td key={fecha} className="p-0.5">
                          {fecha <= editor.hoy && fecha >= f.fechaIngreso ? (
                            <button type="button" className={`${clase} cursor-pointer`} title={c.titulo} aria-label={`${f.nombre}, ${fmtFecha(fecha)}: ${c.titulo}`}
                              onClick={() => setSeleccion({ colaboradorId: f.id, nombre: f.nombre, propio: f.propio, fecha, dia: d ?? null })}>
                              {contenido}
                            </button>
                          ) : <div className={clase} title={c.titulo}>{contenido}</div>}
                        </td>
                      );
                    })}
                    <td className="px-2 text-center font-bold tabular-nums">{i.asistidos}</td>
                    <td className="px-2 text-center font-bold tabular-nums text-warn">{i.tardanzas}</td>
                    <td className="px-2 text-center font-bold tabular-nums text-bad">{i.faltas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <PaginadorLocal pagina={actual} paginas={paginas} ir={setPagina} />
      </section>

      <ModificarAsistencia seleccion={seleccion} editor={editor} cerrar={() => setSeleccion(null)} />
    </>
  );
}
