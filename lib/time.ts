// Utilidades de fecha/hora. La empresa opera en America/Lima (UTC-5, sin horario de verano).
export const TZ = "America/Lima";

export function hoyLima(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d); // YYYY-MM-DD
}

export function mesLima(d: Date = new Date()): string {
  return hoyLima(d).slice(0, 7); // YYYY-MM
}

/** Minutos transcurridos desde las 00:00 en hora de Lima. */
export function minutosDelDiaLima(d: Date = new Date()): number {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0);
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** "08:30:00" | "08:30" -> 510 */
export function horaAMinutos(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** ISO weekday: 1 = lunes ... 7 = domingo, para una fecha YYYY-MM-DD. */
export function isoDiaSemana(fecha: string): number {
  const d = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Lunes de la semana que contiene la fecha. */
export function inicioSemana(fecha: string): string {
  return sumarDias(fecha, -(isoDiaSemana(fecha) - 1));
}

export function rangoMes(ym: string): { desde: string; hasta: string } {
  const [y, m] = ym.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { desde: `${ym}-01`, hasta: `${ym}-${String(ultimo).padStart(2, "0")}` };
}

export function mesAnterior(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

/** Inicio/fin de un día de Lima como instantes ISO (para filtrar timestamptz). */
export const inicioDiaISO = (fecha: string) => `${fecha}T00:00:00-05:00`;
export const finDiaISO = (fecha: string) => `${fecha}T23:59:59.999-05:00`;

export function fmtHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function fmtFecha(fecha: string | null | undefined): string {
  if (!fecha) return "—";
  const [y, m, d] = fecha.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function fmtFechaHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: TZ,
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function soles(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
    minimumFractionDigits: 2,
  }).format(v);
}

export function nombreMes(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("es-PE", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

export function mesSiguiente(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

/** Semanas de lunes a domingo que tocan el mes (las de los extremos pueden incluir días del mes vecino). */
export function semanasDelMes(ym: string): string[][] {
  const { desde, hasta } = rangoMes(ym);
  const semanas: string[][] = [];
  for (let lunes = inicioSemana(desde); lunes <= hasta; lunes = sumarDias(lunes, 7)) {
    semanas.push(Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)));
  }
  return semanas;
}
