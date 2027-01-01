// Filtros del reporte de asistencia (puro): los interpretan igual la pantalla y la ruta de exportación.
import { hoyLima, inicioSemana, rangoMes, sumarDias } from "@/lib/time";
import { esFecha, esMes } from "@/lib/validacion";

export const PERIODOS = ["diario", "semanal", "mensual", "rango"] as const;
export type Periodo = (typeof PERIODOS)[number];
export const MAX_DIAS_RANGO = 366;

export type FiltroReporte = { periodo: Periodo; desde: string; hasta: string; colaborador: string | null; q: string };

export function leerFiltroReporte(sp: Record<string, string | undefined>, hoy = hoyLima()): FiltroReporte {
  const periodo = PERIODOS.find((p) => p === sp.periodo) ?? "mensual";
  const dia = esFecha(sp.dia) ? sp.dia : hoy;
  let desde: string;
  let hasta: string;
  if (periodo === "diario") desde = hasta = dia;
  else if (periodo === "semanal") {
    desde = inicioSemana(dia);
    hasta = sumarDias(desde, 6);
  } else if (periodo === "mensual") ({ desde, hasta } = rangoMes(esMes(sp.mes) ? sp.mes : hoy.slice(0, 7)));
  else {
    desde = esFecha(sp.desde) ? sp.desde : `${hoy.slice(0, 7)}-01`;
    hasta = esFecha(sp.hasta) ? sp.hasta : hoy;
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    const tope = sumarDias(desde, MAX_DIAS_RANGO - 1);
    if (hasta > tope) hasta = tope;
  }
  const colaborador = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sp.colaborador ?? "") ? (sp.colaborador as string) : null;
  return { periodo, desde, hasta, colaborador, q: (sp.q ?? "").slice(0, 80).trim() };
}
