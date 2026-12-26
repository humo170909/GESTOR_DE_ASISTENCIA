"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Search, X } from "lucide-react";
import { Insignia, Vacio } from "@/components/ui";
import { cumpleFiltro, type Filtro, type Indicadores } from "@/lib/asistencia/puntualidad";

export type FilaColaborador = { id: string; nombre: string; busqueda: string; dni: string | null; cargo: string; indicadores: Indicadores };

const OPCIONES: { valor: Filtro; texto: string }[] = [
  { valor: "todos", texto: "Todos los colaboradores" },
  { valor: "tardanzas", texto: "Con tardanzas" },
  { valor: "faltas", texto: "Con faltas" },
  { valor: "puntuales", texto: "Puntuales" },
  { valor: "salidas", texto: "Con salidas anticipadas" },
  { valor: "pendientes", texto: "Con justificaciones pendientes" },
];
const POR_PAGINA = 15;

// Ignora mayúsculas y tildes
const normalizar = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function BuscadorColaboradores({
  filas, mes, mesMaximo, qInicial, estadoInicial, seleccionado,
}: {
  filas: FilaColaborador[];
  mes: string;
  mesMaximo: string;
  qInicial: string;
  estadoInicial: Filtro;
  seleccionado: string | null;
}) {
  const [q, setQ] = useState(qInicial);
  const [estado, setEstado] = useState<Filtro>(estadoInicial);
  const [pagina, setPagina] = useState(1);
  const consulta = useDeferredValue(q);

  const palabras = normalizar(consulta).split(/\s+/).filter(Boolean);
  const visibles = filas.filter((f) => {
    const texto = normalizar(f.busqueda);
    return palabras.every((p) => texto.includes(p)) && cumpleFiltro(f.indicadores, estado);
  });
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA));
  const actual = Math.min(pagina, paginas);

  const parametros = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ mes, ...(q.trim() && { q: q.trim() }), ...(estado !== "todos" && { estado }), ...extra });
    return `/tardanzas?${p}`;
  };
  // La URL conserva los filtros al recargar o compartir, sin volver a consultar el servidor
  const recordar = (nuevoQ: string, nuevoEstado: Filtro) => {
    const p = new URLSearchParams(window.location.search);
    if (nuevoQ.trim()) p.set("q", nuevoQ.trim()); else p.delete("q");
    if (nuevoEstado !== "todos") p.set("estado", nuevoEstado); else p.delete("estado");
    window.history.replaceState(null, "", `${window.location.pathname}?${p}`);
  };
  const buscar = (valor: string) => { setQ(valor); setPagina(1); recordar(valor, estado); };
  const filtrar = (valor: Filtro) => { setEstado(valor); setPagina(1); recordar(q, valor); };

  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-line px-4 py-4 sm:px-5 lg:grid-cols-[1fr_auto_auto] lg:items-end">
        <div>
          <label htmlFor="buscar-colaborador" className="mb-1.5 block text-base font-bold">Buscar colaborador</label>
          <div className="relative">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
            <input
              id="buscar-colaborador"
              type="search"
              value={q}
              maxLength={80}
              onChange={(e) => buscar(e.target.value)}
              placeholder="Escribe el nombre o apellido del colaborador"
              autoComplete="off"
              className="input border-2 [&::-webkit-search-cancel-button]:hidden"
              style={{ paddingLeft: 38, paddingRight: 40 }}
            />
            {q && (
              <button type="button" onClick={() => buscar("")} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-surface-2">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        <label className="block">
          <span className="label">Estado de asistencia</span>
          <select className="input lg:w-60" value={estado} onChange={(e) => filtrar(e.target.value as Filtro)}>
            {OPCIONES.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
          </select>
        </label>
        <form action="/tardanzas" className="flex items-end gap-2">
          <label className="block min-w-0 flex-1">
            <span className="label">Mes y año</span>
            <input key={mes} type="month" name="mes" defaultValue={mes} max={mesMaximo} required className="input lg:w-44" />
          </label>
          {q.trim() && <input type="hidden" name="q" value={q.trim()} />}
          {estado !== "todos" && <input type="hidden" name="estado" value={estado} />}
          {seleccionado && <input type="hidden" name="colaborador" value={seleccionado} />}
          <button className="btn">Ver</button>
        </form>
      </div>

      <p role="status" className="px-4 py-2 text-[12px] text-muted sm:px-5">{visibles.length} de {filas.length} colaboradores</p>

      {visibles.length === 0 ? <Vacio texto="No se encontraron colaboradores" /> : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr><th>Colaborador</th><th className="num">Puntualidad</th><th className="num">Días asistidos</th><th className="num">Tardanzas</th><th className="num">Min. tarde</th><th className="num">Salidas antic.</th><th className="num">Min. antic.</th><th className="num">Faltas</th><th><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody>
              {visibles.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA).map((f) => {
                const i = f.indicadores;
                return (
                  <tr key={f.id} aria-current={f.id === seleccionado || undefined} className={f.id === seleccionado ? "bg-primary-soft" : ""}>
                    <td className="font-semibold">
                      {f.nombre}
                      <span className="block text-[11px] font-normal text-muted">{f.cargo}{f.dni && ` · DNI ${f.dni}`}</span>
                    </td>
                    <td className="num">
                      {i.porcentaje === null ? <span className="text-[12px] text-muted">Sin datos suficientes</span>
                        : <Insignia tono={i.porcentaje >= 90 ? "ok" : i.porcentaje >= 70 ? "warn" : "bad"}>{i.porcentaje}%</Insignia>}
                    </td>
                    <td className="num">{i.asistidos}</td>
                    <td className="num">{i.tardanzas > 0 ? <Insignia tono="warn">{i.tardanzas}</Insignia> : 0}</td>
                    <td className="num">{i.minutosTardanza}</td>
                    <td className="num">{i.salidasAnticipadas}</td>
                    <td className="num">{i.minutosAnticipada}</td>
                    <td className="num">{i.faltas > 0 ? <Insignia tono="bad">{i.faltas}</Insignia> : 0}</td>
                    <td className="text-right"><Link className="btn btn-sm" href={`${parametros({ colaborador: f.id })}#ficha`}>Ver detalle</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {paginas > 1 && (
        <nav aria-label="Paginación" className="flex items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px]">
          <span className="text-muted">Página {actual} de {paginas}</span>
          <span className="flex gap-2">
            <button type="button" className="btn btn-sm" disabled={actual === 1} onClick={() => setPagina(actual - 1)}>← Anterior</button>
            <button type="button" className="btn btn-sm" disabled={actual === paginas} onClick={() => setPagina(actual + 1)}>Siguiente →</button>
          </span>
        </nav>
      )}
    </section>
  );
}
