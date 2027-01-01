import { FileSpreadsheet, FileText } from "lucide-react";
import { Seccion, Vacio } from "@/components/ui";
import { FiltrosAsistencia } from "@/features/reportes/FiltrosAsistencia";
import { reporteAsistencia } from "@/lib/reportes/asistencia";
import type { Reporte } from "@/lib/reportes/build";
import { leerFiltroReporte } from "@/lib/reportes/periodo";
import { admin } from "@/lib/supabase/admin";
import { nombreCompleto } from "@/lib/texto";
import { hoyLima } from "@/lib/time";

function Tabla({ columnas, filas }: Pick<Reporte, "columnas" | "filas">) {
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="tbl">
        <thead><tr>{columnas.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {filas.map((f, i) => <tr key={i}>{f.map((v, j) => <td key={j}>{v === "" ? "—" : v}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export async function ReporteAsistencia({ sp }: { sp: Record<string, string | undefined> }) {
  const filtro = leerFiltroReporte(sp);
  const [{ data }, reporte] = await Promise.all([
    admin().from("colaboradores").select("id,nombres,apellidos,dni").order("apellidos"),
    reporteAsistencia(filtro),
  ]);
  const colaboradores = (data ?? []).map((c) => ({ id: c.id as string, nombre: nombreCompleto(c), busqueda: `${c.nombres} ${c.apellidos} ${c.dni}` }));
  // Los enlaces de exportación llevan los filtros YA aplicados en pantalla
  const consulta = new URLSearchParams({
    periodo: filtro.periodo, dia: filtro.desde, mes: filtro.desde.slice(0, 7), desde: filtro.desde, hasta: filtro.hasta,
    ...(filtro.q && { q: filtro.q }), ...(filtro.colaborador && { colaborador: filtro.colaborador }),
  });
  const exportar = (formato: string) => `/api/reportes/asistencia_colaborador?${consulta}&formato=${formato}`;

  return (
    <div id="asistencia" className="scroll-mt-20">
      <Seccion
        titulo="Asistencia por colaborador"
        descripcion={`${reporte.titulo} · ${reporte.subtitulo}`}
        acciones={
          <div className="flex gap-2">
            <a className="btn btn-sm" href={exportar("xlsx")}><FileSpreadsheet size={14} /> Excel</a>
            <a className="btn btn-sm" href={exportar("pdf")}><FileText size={14} /> PDF</a>
          </div>
        }
      >
        <div className="grid gap-4">
          <FiltrosAsistencia key={consulta.toString()} colaboradores={colaboradores} filtro={filtro} hoy={hoyLima()} />
          {reporte.resumen && reporte.resumen.length > 0 && (
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-surface-2 p-3 sm:grid-cols-4 lg:grid-cols-7">
              {reporte.resumen.map(([k, v]) => <div key={k}><dt className="text-[11px] text-muted">{k}</dt><dd className="font-bold tabular-nums">{v}</dd></div>)}
            </dl>
          )}
          {reporte.filas.length === 0 ? <Vacio texto={filtro.q && !filtro.colaborador ? "No se encontraron colaboradores" : "Sin registros en el periodo."} /> : <Tabla {...reporte} />}
          {reporte.extra && reporte.extra.filas.length > 0 && (
            <div>
              <h4 className="mb-2 font-bold">{reporte.extra.titulo}</h4>
              <Tabla {...reporte.extra} />
            </div>
          )}
        </div>
      </Seccion>
    </div>
  );
}
