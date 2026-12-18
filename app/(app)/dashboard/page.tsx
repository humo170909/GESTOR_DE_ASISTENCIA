import Link from "next/link";
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, CalendarDays, Landmark, PiggyBank, Receipt, Wallet } from "lucide-react";
import { Insignia, PageHeader, Progreso, Seccion, StatCard, Vacio } from "@/components/ui";
import { DashboardCharts } from "@/features/dashboard/ChartsLazy";
import { cargarDashboard } from "@/features/dashboard/data";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, hoyLima, nombreMes, soles } from "@/lib/time";
import { CATEGORIA_LABEL, type CategoriaGasto } from "@/types";

export const metadata = { title: "Dashboard — KRD" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ fecha?: string; anio?: string; supervisor?: string }> }) {
  await requireModulo("dashboard");
  const sp = await searchParams;
  const hoy = hoyLima();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") && (sp.fecha as string) <= hoy ? (sp.fecha as string) : hoy;
  const anioActual = Number(hoy.slice(0, 4));
  const anio = /^\d{4}$/.test(sp.anio ?? "") ? Number(sp.anio) : Number(fecha.slice(0, 4));

  // El filtro de supervisor se valida (UUID) y se confirma contra la lista; ambas consultas corren en paralelo
  const supParam = /^[0-9a-f-]{36}$/i.test(sp.supervisor ?? "") ? (sp.supervisor as string) : null;
  const [{ data: sups }, d0] = await Promise.all([
    admin().from("perfiles").select("id,nombre").eq("rol", "supervisor").eq("activo", true).order("nombre"),
    cargarDashboard({ fecha, anio, supervisor: supParam }),
  ]);
  const supervisor = (sups ?? []).find((s) => s.id === supParam)?.id ?? null;
  const d = supervisor === supParam ? d0 : await cargarDashboard({ fecha, anio, supervisor: null }); // UUID desconocido → vista general
  const v = d.variacionIngresos;
  const maxCat = Math.max(1, ...d.categorias.map((c) => Number(c.total)));
  const anios = Array.from({ length: 5 }, (_, i) => anioActual - i);

  return (
    <>
      <PageHeader titulo="Dashboard" descripcion={`Control de ingresos, gastos y saldo — ${nombreMes(fecha.slice(0, 7))}`}>
        <form className="flex flex-wrap items-center gap-2">
          <input type="date" name="fecha" defaultValue={fecha} max={hoy} className="input" style={{ width: 160 }} aria-label="Fecha" />
          <select name="anio" defaultValue={String(anio)} className="input" style={{ width: 100 }} aria-label="Año">
            {anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select name="supervisor" defaultValue={supervisor ?? ""} className="input" style={{ width: 190 }} aria-label="Supervisor">
            <option value="">Todos los supervisores</option>
            {(sups ?? []).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
          <button className="btn btn-primary">Filtrar</button>
        </form>
      </PageHeader>

      {d.pendientes > 0 && (
        <p role="alert" className="flex items-center gap-2 rounded-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">
          <AlertTriangle size={16} /> Hay {d.pendientes} registro(s) de días anteriores que aún no tienen cierre presentado.
          <Link href="/registro-diario" className="font-semibold underline">Revisar</Link>
        </p>
      )}

      <section aria-label="Resumen del mes" className="grid grid-cols-2 gap-4 rounded-xl p-4 text-white sm:p-6 md:grid-cols-4 md:gap-5" style={{ background: "var(--hero)" }}>
        {([
          ["Ingresos del mes", soles(d.mes.ingresos)],
          ["Gastos del mes", soles(d.mes.gastos)],
          ["Saldo mensual", soles(d.mes.saldo)],
          ["Vs. mes anterior", v === null ? "Sin datos previos" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(1)}%`],
        ] as const).map(([t, val]) => (
          <div key={t}>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#a9b8e6]">{t}</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums sm:text-2xl">{val}</p>
          </div>
        ))}
      </section>

      <section aria-label="Indicadores" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        <StatCard titulo={`Ingresos del día (${fmtFecha(fecha)})`} valor={soles(d.dia.ingresos)} icono={ArrowUpCircle} tono="ok" />
        <StatCard titulo="Gastos del día" valor={soles(d.dia.gastos)} icono={ArrowDownCircle} tono="bad" />
        <StatCard titulo="Saldo del día" valor={soles(d.dia.saldo)} icono={Landmark} tono={d.dia.saldo >= 0 ? "primary" : "bad"} />
        <StatCard titulo="Ingresos del mes" valor={soles(d.mes.ingresos)} icono={PiggyBank} tono="ok" detalle={`Mes anterior: ${soles(d.prev.ingresos)}`} />
        <StatCard titulo="Gastos del mes" valor={soles(d.mes.gastos)} icono={Wallet} tono="bad" detalle={`Mes anterior: ${soles(d.prev.gastos)}`} />
        <StatCard titulo="Saldo mensual" valor={soles(d.mes.saldo)} icono={CalendarDays} tono={d.mes.saldo >= 0 ? "accent" : "bad"} detalle={`Mes anterior: ${soles(d.prev.saldo)}`} />
      </section>

      <DashboardCharts dias={d.serieDias} meses={d.serieMeses} medios={d.medios} />

      <div className="grid gap-6 xl:grid-cols-2">
        <Seccion titulo="Rendimiento de supervisores" descripcion="Mes seleccionado" sinPadding>
          {d.supervisores.length === 0 ? <Vacio texto="No hay supervisores activos." /> : (
            <table className="tbl">
              <thead><tr><th>Supervisor</th><th className="num">Registros</th><th className="num">Cerrados</th><th className="num">Ingresos</th><th className="num">Gastos</th><th className="num">Saldo</th></tr></thead>
              <tbody>
                {d.supervisores.map((s) => (
                  <tr key={s.supervisor_id}>
                    <td className="font-semibold">{s.nombre}</td>
                    <td className="num">{s.registros}</td>
                    <td className="num"><Insignia tono={Number(s.cerrados) === Number(s.registros) && Number(s.registros) > 0 ? "ok" : "warn"}>{s.cerrados}</Insignia></td>
                    <td className="num">{soles(s.ingresos)}</td>
                    <td className="num">{soles(s.gastos)}</td>
                    <td className="num font-semibold">{soles(s.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Seccion>

        <Seccion titulo="Gastos por categoría" descripcion="Mes seleccionado">
          {d.categorias.length === 0 ? <Vacio texto="Sin gastos en el mes." /> : (
            <ul className="grid gap-3">
              {d.categorias.map((c) => (
                <li key={c.categoria}>
                  <div className="mb-1 flex justify-between text-[13px]">
                    <span className="font-semibold">{CATEGORIA_LABEL[c.categoria as CategoriaGasto] ?? c.categoria} <span className="font-normal text-muted">({c.cantidad})</span></span>
                    <span className="tabular-nums">{soles(c.total)}</span>
                  </div>
                  <Progreso valor={(Number(c.total) / maxCat) * 100} tono="warn" />
                </li>
              ))}
            </ul>
          )}
        </Seccion>
      </div>

      <p className="flex items-center gap-1.5 text-[12px] text-muted"><Receipt size={13} /> Los totales incluyen registros abiertos y cerrados; los anulados se excluyen.</p>
    </>
  );
}
