"use client";

import { useState } from "react";
import { CampoBusqueda } from "@/components/ui/CampoBusqueda";
import type { FiltroReporte, Periodo } from "@/lib/reportes/periodo";
import { coincide } from "@/lib/texto";

export function FiltrosAsistencia({ colaboradores, filtro, hoy }: {
  colaboradores: { id: string; nombre: string; busqueda: string }[];
  filtro: FiltroReporte;
  hoy: string;
}) {
  const [q, setQ] = useState(filtro.q);
  const [colaborador, setColaborador] = useState(filtro.colaborador ?? "");
  const [periodo, setPeriodo] = useState<Periodo>(filtro.periodo);
  const visibles = colaboradores.filter((c) => coincide(c.busqueda, q));

  return (
    <form action="/reportes#asistencia" className="grid gap-3">
      <CampoBusqueda id="buscar-reporte" valor={q} placeholder="Nombre, apellido o DNI"
        alCambiar={(v) => {
          setQ(v);
          // Una selección que ya no coincide con la búsqueda se suelta para no consultar a otra persona
          const elegido = colaboradores.find((c) => c.id === colaborador);
          if (elegido && !coincide(elegido.busqueda, v)) setColaborador("");
        }} />
      <input type="hidden" name="q" value={q} />
      {q && visibles.length === 0 && <p role="status" className="text-[13px] text-warn">No se encontraron colaboradores</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="label">Colaborador</span>
          <select name="colaborador" className="input" value={colaborador} onChange={(e) => setColaborador(e.target.value)}>
            <option value="">Todos los que coinciden ({visibles.length})</option>
            {visibles.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Periodo</span>
          <select name="periodo" className="input" value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>
            <option value="diario">Diario</option><option value="semanal">Semanal (lunes a domingo)</option>
            <option value="mensual">Mensual</option><option value="rango">Rango de fechas</option>
          </select>
        </label>
        {(periodo === "diario" || periodo === "semanal") && (
          <label className="block"><span className="label">{periodo === "diario" ? "Día" : "Un día de la semana"}</span><input type="date" name="dia" required className="input" defaultValue={filtro.desde} /></label>
        )}
        {periodo === "mensual" && (
          <label className="block"><span className="label">Mes y año</span><input type="month" name="mes" required className="input" defaultValue={filtro.desde.slice(0, 7)} max={hoy.slice(0, 7)} /></label>
        )}
        {periodo === "rango" && (
          <>
            <label className="block"><span className="label">Desde</span><input type="date" name="desde" required className="input" defaultValue={filtro.desde} /></label>
            <label className="block"><span className="label">Hasta</span><input type="date" name="hasta" required className="input" defaultValue={filtro.hasta} /></label>
          </>
        )}
        <div className="flex items-end"><button className="btn btn-primary w-full">Consultar</button></div>
      </div>
    </form>
  );
}
