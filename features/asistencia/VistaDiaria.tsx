"use client";

import { useDeferredValue, useState } from "react";
import { Pencil } from "lucide-react";
import { Insignia, Vacio } from "@/components/ui";
import { CampoBusqueda } from "@/components/ui/CampoBusqueda";
import { ModificarAsistencia, type Editor, type Seleccion } from "@/features/asistencia/ModificarAsistencia";
import type { Dia } from "@/lib/asistencia/puntualidad";
import { coincide } from "@/lib/texto";
import { fmtHora } from "@/lib/time";

export type FilaDiaria = {
  id: string; nombre: string; busqueda: string; cargo: string; propio: boolean; horario: string; sinHorario: boolean;
  dia: Dia | null; origen: string | null; etiqueta: string; tono?: "ok" | "warn" | "bad" | "info" | "primary";
};

export function VistaDiaria({ filas, fecha, editor }: { filas: FilaDiaria[]; fecha: string; editor: Editor }) {
  const [q, setQ] = useState("");
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const consulta = useDeferredValue(q);
  const visibles = filas.filter((f) => coincide(f.busqueda, consulta));

  return (
    <>
      <div className="px-5 pb-4"><CampoBusqueda id="buscar-dia" valor={q} alCambiar={setQ} placeholder="Nombre, apellido o DNI" /></div>
      {visibles.length === 0 ? <Vacio texto="No se encontraron colaboradores" /> : (
        <div className="relative overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr><th>Colaborador</th><th>Horario</th><th>Entrada</th><th>Salida</th><th className="num">Tardanza</th><th>Justificación</th><th>Origen</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody>
              {visibles.map((f) => {
                const d = f.dia;
                const j = d?.justificacion;
                return (
                  <tr key={f.id}>
                    <td className="font-semibold">{f.nombre}<span className="block text-[12px] font-normal text-muted">{f.cargo}</span></td>
                    <td className="text-[12px]">{f.sinHorario ? <span className="text-warn">{f.horario}</span> : f.horario}</td>
                    <td>{fmtHora(d?.entrada)}</td>
                    <td>{fmtHora(d?.salida)}{d && d.minutosAnticipada > 0 && <span className="ml-1 text-[11px] text-warn">(−{d.minutosAnticipada}m)</span>}</td>
                    <td className="num">{d && d.minutosTardanza > 0 ? `${d.minutosTardanza} min` : "—"}</td>
                    <td>{d && d.minutosTardanza > 0 ? (j ? <Insignia tono={j.estado_revision === "observada" ? "warn" : j.estado_revision === "revisada" ? "ok" : "info"}>{j.estado_revision}</Insignia> : <Insignia tono="bad">Sin justificar</Insignia>) : "—"}</td>
                    <td className="capitalize">{f.origen ?? "—"}</td>
                    <td><Insignia tono={f.tono}>{f.etiqueta}</Insignia></td>
                    <td className="text-right">
                      {fecha <= editor.hoy && (
                        <button type="button" className="btn btn-sm" onClick={() => setSeleccion({ colaboradorId: f.id, nombre: f.nombre, propio: f.propio, fecha, dia: d })}>
                          <Pencil size={13} /> Modificar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ModificarAsistencia seleccion={seleccion} editor={editor} cerrar={() => setSeleccion(null)} />
    </>
  );
}
