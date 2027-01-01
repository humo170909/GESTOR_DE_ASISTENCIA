import { FileSpreadsheet, FileText } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { ReporteAsistencia } from "@/features/reportes/ReporteAsistencia";
import { requireModulo } from "@/lib/auth/dal";
import { puede } from "@/lib/auth/permissions";
import { TIPOS_REPORTE } from "@/lib/reportes/build";
import { admin } from "@/lib/supabase/admin";
import { hoyLima, mesLima } from "@/lib/time";

export const metadata = { title: "Reportes — KRD" };

export default async function ReportesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireModulo("reportes");
  const sp = await searchParams;
  const hoy = hoyLima();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? (sp.mes as string) : mesLima();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") && (sp.fecha as string) <= hoy ? (sp.fecha as string) : hoy;
  const { data: sups } = await admin().from("perfiles").select("id,nombre").eq("rol", "supervisor").eq("activo", true).order("nombre");
  const supervisor = (sups ?? []).find((s) => s.id === sp.supervisor)?.id ?? "";
  const tipos = Object.entries(TIPOS_REPORTE).filter(([, d]) => puede(user.rol, d.modulo));
  const q = (id: string, usa: string, fmt: string) =>
    `/api/reportes/${id}?${usa === "fecha" ? `fecha=${fecha}` : `mes=${mes}`}${supervisor ? `&supervisor=${supervisor}` : ""}&formato=${fmt}`;

  return (
    <>
      <PageHeader titulo="Reportes" descripcion="Exporta la información en Excel o PDF.">
        <form className="flex flex-wrap items-center gap-2">
          <input type="date" name="fecha" defaultValue={fecha} max={hoy} className="input" style={{ width: 160 }} aria-label="Fecha (cierre diario)" />
          <input type="month" name="mes" defaultValue={mes} max={mesLima()} className="input" style={{ width: 160 }} aria-label="Mes" />
          <select name="supervisor" defaultValue={supervisor} className="input" style={{ width: 190 }} aria-label="Supervisor">
            <option value="">Todos los supervisores</option>
            {(sups ?? []).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
          <button className="btn btn-primary">Aplicar</button>
        </form>
      </PageHeader>
      <ReporteAsistencia sp={sp} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {tipos.map(([id, d]) => (
          <div key={id} className="card card-pad flex flex-col gap-3">
            <h3 className="text-base font-bold">{d.label}</h3>
            <p className="text-[12px] text-muted">{d.usa === "fecha" ? `Fecha: ${fecha}` : d.usa === "ninguno" ? "Todas las versiones" : `Periodo: ${mes}`}</p>
            <div className="mt-auto flex gap-2">
              <a className="btn btn-sm" href={q(id, d.usa, "xlsx")}><FileSpreadsheet size={14} /> Excel</a>
              <a className="btn btn-sm" href={q(id, d.usa, "pdf")}><FileText size={14} /> PDF</a>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
