import "server-only";
import { admin } from "@/lib/supabase/admin";
import { mesAnterior, rangoMes } from "@/lib/time";
import { MEDIOS_INGRESO, MEDIO_LABEL, type MedioIngreso } from "@/types";

export type Dia = {
  dia: string; yape_tienda: number; yape_virtual: number; plin: number; tarjeta: number; efectivo: number;
  ingresos: number; gastos: number; saldo: number; registros: number;
};
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const num = (v: unknown) => Number(v ?? 0);
const suma = (xs: Dia[], k: "ingresos" | "gastos" | "saldo" | MedioIngreso) => xs.reduce((s, d) => s + num(d[k]), 0);

export async function cargarDashboard(p: { fecha: string; anio: number; supervisor: string | null }) {
  const mes = p.fecha.slice(0, 7);
  const prev = mesAnterior(mes);
  const sup = p.supervisor;

  const [rAnio, rMes, rSup, rCat, rPend] = await Promise.all([
    admin().rpc("resumen_financiero", { p_desde: `${p.anio}-01-01`, p_hasta: `${p.anio}-12-31`, p_supervisor: sup }),
    admin().rpc("resumen_financiero", { p_desde: rangoMes(prev).desde, p_hasta: rangoMes(mes).hasta, p_supervisor: sup }),
    admin().rpc("rendimiento_supervisores", { p_desde: rangoMes(mes).desde, p_hasta: rangoMes(mes).hasta }),
    admin().rpc("gastos_por_categoria", { p_desde: rangoMes(mes).desde, p_hasta: rangoMes(mes).hasta, p_supervisor: sup }),
    admin().from("registros_diarios").select("id", { count: "exact", head: true }).eq("estado", "abierto").lt("fecha", p.fecha),
  ]);
  for (const r of [rAnio, rMes, rSup, rCat]) if (r.error) throw new Error(r.error.message);

  const anio = (rAnio.data ?? []) as Dia[];
  const ambos = (rMes.data ?? []) as Dia[];
  const delMes = ambos.filter((d) => d.dia.startsWith(mes));
  const delPrev = ambos.filter((d) => d.dia.startsWith(prev));
  const hoy = ambos.find((d) => d.dia === p.fecha);

  // Serie diaria del mes (+ saldo acumulado)
  let acum = 0;
  const serieDias = delMes.map((d) => {
    acum += num(d.saldo);
    return { dia: Number(d.dia.slice(8, 10)), ingresos: num(d.ingresos), gastos: num(d.gastos), saldo: num(d.saldo), acumulado: acum, anterior: num(delPrev[Number(d.dia.slice(8, 10)) - 1]?.ingresos) };
  });

  // Serie mensual del año
  const serieMeses = MESES.map((m, i) => {
    const pre = `${p.anio}-${String(i + 1).padStart(2, "0")}`;
    const f = anio.filter((d) => d.dia.startsWith(pre));
    return { mes: m, ingresos: suma(f, "ingresos"), gastos: suma(f, "gastos"), saldo: suma(f, "saldo") };
  });

  const medios = MEDIOS_INGRESO.map((m) => ({ medio: MEDIO_LABEL[m], clave: m, actual: suma(delMes, m), anterior: suma(delPrev, m) }));

  const ingMes = suma(delMes, "ingresos");
  const ingPrev = suma(delPrev, "ingresos");
  return {
    dia: { ingresos: num(hoy?.ingresos), gastos: num(hoy?.gastos), saldo: num(hoy?.saldo) },
    mes: { ingresos: ingMes, gastos: suma(delMes, "gastos"), saldo: suma(delMes, "saldo") },
    prev: { ingresos: ingPrev, gastos: suma(delPrev, "gastos"), saldo: suma(delPrev, "saldo") },
    variacionIngresos: ingPrev > 0 ? ((ingMes - ingPrev) / ingPrev) * 100 : null,
    serieDias,
    serieMeses,
    medios,
    supervisores: (rSup.data ?? []) as { supervisor_id: string; nombre: string; registros: number; cerrados: number; ingresos: number; gastos: number; saldo: number }[],
    categorias: (rCat.data ?? []) as { categoria: string; total: number; cantidad: number }[],
    pendientes: rPend.count ?? 0,
  };
}
