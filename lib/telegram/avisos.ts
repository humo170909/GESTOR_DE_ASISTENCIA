// Textos de los avisos a Telegram. Módulo puro (sin dependencias de la app) para poder probarlo.
// Solo existen los avisos de: entrada/salida (colaboradores y supervisora) y registro diario de ingresos y gastos.
const soles = (n: number) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(n);

export type Persona = { nombre: string; rol: string | null; cargo: string };
const esSupervisora = (p: Persona) => p.rol === "supervisor";

export function avisoEntrada(
  p: Persona,
  fecha: string,
  hora: string,
  ev: { evaluacion: "puntual" | "tarde" | "sin_horario" | "sin_tolerancia"; programada: string | null; minutos: number; tolerancia: number | null },
): string {
  const titulo = esSupervisora(p) ? "ENTRADA DE LA SUPERVISORA" : "ENTRADA DE COLABORADOR";
  const estado =
    ev.evaluacion === "tarde"
      ? `⚠️ Tardanza de ${ev.minutos} min (horario ${ev.programada}, tolerancia ${ev.tolerancia} min)`
      : ev.evaluacion === "puntual"
        ? `✅ Puntual (horario ${ev.programada})`
        : ev.evaluacion === "sin_horario"
          ? "ℹ️ Horario pendiente de configuración: sin evaluar"
          : "ℹ️ Tolerancia pendiente de configuración: sin evaluar";
  return `🟢 ${titulo}\n👤 ${p.nombre}${p.cargo ? ` · ${p.cargo}` : ""}\n📅 ${fecha} · 🕒 ${hora}\n${estado}`;
}

export function avisoSalida(p: Persona, fecha: string, hora: string, horaEntrada: string, trabajadoMin: number, anticipadaMin: number): string {
  const titulo = esSupervisora(p) ? "SALIDA DE LA SUPERVISORA" : "SALIDA DE COLABORADOR";
  const h = Math.floor(trabajadoMin / 60);
  const m = trabajadoMin % 60;
  const extra = anticipadaMin > 0 ? `\n⚠️ Salida anticipada: ${anticipadaMin} min antes del horario` : "";
  return `🔴 ${titulo}\n👤 ${p.nombre}${p.cargo ? ` · ${p.cargo}` : ""}\n📅 ${fecha} · 🕒 ${hora}\nEntrada ${horaEntrada} · Tiempo trabajado: ${h} h ${m} min${extra}`;
}

export type Ingresos = { yape_tienda: number; yape_virtual: number; plin: number; tarjeta: number; efectivo: number };

export function avisoIngresos(supervisor: string, fecha: string, v: Ingresos, actor: string | null, existia: boolean): string {
  const total = v.yape_tienda + v.yape_virtual + v.plin + v.tarjeta + v.efectivo;
  const quien = actor && actor !== supervisor ? `\n✍️ Registrado por ${actor}` : "";
  return (
    `💰 REGISTRO DIARIO — INGRESOS ${existia ? "ACTUALIZADOS" : "REGISTRADOS"}\n👤 ${supervisor} · 📅 ${fecha}\n` +
    `Yape tienda: ${soles(v.yape_tienda)}\nYape virtual: ${soles(v.yape_virtual)}\nPlin: ${soles(v.plin)}\nTarjeta: ${soles(v.tarjeta)}\nEfectivo: ${soles(v.efectivo)}\n` +
    `TOTAL INGRESOS: ${soles(total)}${quien}`
  );
}

export function avisoGasto(
  supervisor: string,
  fecha: string,
  g: { descripcion: string; categoria: string; importe: number; responsable: string; metodo: string },
  actor: string | null,
): string {
  const quien = actor && actor !== supervisor ? `\n✍️ Registrado por ${actor}` : "";
  return `🧾 REGISTRO DIARIO — GASTO REGISTRADO\n👤 ${supervisor} · 📅 ${fecha}\n${g.descripcion} (${g.categoria})\nImporte: ${soles(g.importe)} · ${g.metodo}\nResponsable: ${g.responsable}${quien}`;
}

export function avisoCierre(supervisor: string, fecha: string, ingresos: number, gastos: number, actor: string | null): string {
  const saldo = ingresos - gastos;
  const quien = actor && actor !== supervisor ? `\n✍️ Presentado por ${actor}` : "";
  return `📒 REGISTRO DIARIO — CIERRE PRESENTADO\n👤 ${supervisor} · 📅 ${fecha}\nIngresos: ${soles(ingresos)}\nGastos: ${soles(gastos)}\nSALDO: ${soles(saldo)}${quien}`;
}
