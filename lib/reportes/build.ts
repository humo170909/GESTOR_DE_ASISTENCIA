import "server-only";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, fmtFechaHora, fmtHora, inicioDiaISO, finDiaISO, mesAnterior, nombreMes, rangoMes } from "@/lib/time";
import type { Modulo } from "@/lib/auth/permissions";
import { CATEGORIA_LABEL, MEDIOS_INGRESO, MEDIO_LABEL, type CategoriaGasto } from "@/types";

export type Reporte = { titulo: string; subtitulo: string; columnas: string[]; filas: (string | number)[][] };
export type ParamsReporte = { mes: string; fecha: string; supervisor: string | null };

// Todos los reportes son del administrador (el supervisor consulta sus registros en Registro diario).
export const TIPOS_REPORTE: Record<string, { label: string; modulo: Modulo; usa: "fecha" | "mes" | "ninguno" }> = {
  cierre_diario: { label: "Cierre diario", modulo: "reportes", usa: "fecha" },
  resumen_mensual: { label: "Resumen mensual", modulo: "reportes", usa: "mes" },
  ingresos_medio: { label: "Ingresos por medio de pago", modulo: "reportes", usa: "mes" },
  gastos_categoria: { label: "Gastos por categoría", modulo: "reportes", usa: "mes" },
  registros_supervisor: { label: "Registros por supervisor", modulo: "reportes", usa: "mes" },
  comparacion_mensual: { label: "Comparación mensual (6 meses)", modulo: "reportes", usa: "mes" },
  historial_modificaciones: { label: "Historial de modificaciones", modulo: "reportes", usa: "mes" },
  asistencia: { label: "Asistencia", modulo: "reportes", usa: "mes" },
  tardanzas: { label: "Tardanzas (resumen mensual)", modulo: "reportes", usa: "mes" },
  justificaciones: { label: "Justificaciones de tardanza", modulo: "reportes", usa: "mes" },
  permisos: { label: "Solicitudes de permiso", modulo: "reportes", usa: "mes" },
  horarios: { label: "Horarios vigentes (historial)", modulo: "reportes", usa: "ninguno" },
};

const n2 = (v: unknown) => Number(Number(v ?? 0).toFixed(2));

type Dia = { dia: string; yape_tienda: number; yape_virtual: number; plin: number; tarjeta: number; efectivo: number; ingresos: number; gastos: number; saldo: number; registros: number };

async function resumen(desde: string, hasta: string, supervisor: string | null): Promise<Dia[]> {
  const { data, error } = await admin().rpc("resumen_financiero", { p_desde: desde, p_hasta: hasta, p_supervisor: supervisor });
  if (error) throw new Error(error.message);
  return (data ?? []) as Dia[];
}

/** Lee todas las filas paginando (PostgREST limita a 1000 por solicitud). */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 50; i++) {
    const { data, error } = await pagina(i * 1000, i * 1000 + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

const resumenJson = (o: unknown) => {
  if (!o || typeof o !== "object") return "";
  const x = o as Record<string, unknown>;
  const claves = ["estado", "yape_tienda", "yape_virtual", "plin", "tarjeta", "efectivo", "total_ingresos", "descripcion", "categoria", "importe", "responsable", "metodo_pago"];
  return claves.filter((k) => x[k] !== undefined && x[k] !== null).map((k) => `${k}=${x[k]}`).join("; ");
};

export async function construirReporte(tipo: string, p: ParamsReporte): Promise<Reporte> {
  const { desde, hasta } = rangoMes(p.mes);
  const periodo = nombreMes(p.mes);
  const db = admin();

  switch (tipo) {
    case "cierre_diario": {
      type R = { estado: string; yape_tienda: number; yape_virtual: number; plin: number; tarjeta: number; efectivo: number; total_ingresos: number; id: string; supervisor: { nombre: string } | null };
      let q = db.from("registros_diarios").select("id,estado,yape_tienda,yape_virtual,plin,tarjeta,efectivo,total_ingresos,supervisor:perfiles!registros_diarios_supervisor_id_fkey(nombre)").eq("fecha", p.fecha).neq("estado", "anulado");
      if (p.supervisor) q = q.eq("supervisor_id", p.supervisor);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      const regs = (data ?? []) as unknown as R[];
      const ids = regs.map((r) => r.id);
      const gastos = new Map<string, number>();
      if (ids.length) {
        const { data: g } = await db.from("gastos").select("registro_id,importe").in("registro_id", ids).eq("estado", "activo");
        (g ?? []).forEach((x) => gastos.set(x.registro_id, (gastos.get(x.registro_id) ?? 0) + Number(x.importe)));
      }
      const filas = regs.map((r) => {
        const g = gastos.get(r.id) ?? 0;
        return [r.supervisor?.nombre ?? "", r.estado, n2(r.yape_tienda), n2(r.yape_virtual), n2(r.plin), n2(r.tarjeta), n2(r.efectivo), n2(r.total_ingresos), n2(g), n2(Number(r.total_ingresos) - g)];
      });
      if (filas.length > 1) {
        const t = (i: number) => n2(filas.reduce((s, f) => s + Number(f[i]), 0));
        filas.push(["TOTAL", "", t(2), t(3), t(4), t(5), t(6), t(7), t(8), t(9)]);
      }
      return {
        titulo: "Cierre diario", subtitulo: fmtFecha(p.fecha),
        columnas: ["Supervisor", "Estado", "Yape tienda", "Yape virtual", "Plin", "Tarjeta", "Efectivo", "Total ingresos", "Total gastos", "Saldo"],
        filas,
      };
    }
    case "resumen_mensual": {
      const f = await resumen(desde, hasta, p.supervisor);
      const filas: (string | number)[][] = f.filter((d) => d.registros > 0 || d.gastos > 0).map((d) => [fmtFecha(d.dia), n2(d.ingresos), n2(d.gastos), n2(d.saldo), d.registros]);
      filas.push(["TOTAL", n2(f.reduce((s, d) => s + Number(d.ingresos), 0)), n2(f.reduce((s, d) => s + Number(d.gastos), 0)), n2(f.reduce((s, d) => s + Number(d.saldo), 0)), f.reduce((s, d) => s + d.registros, 0)]);
      return { titulo: "Resumen mensual", subtitulo: periodo, columnas: ["Fecha", "Ingresos", "Gastos", "Saldo", "Registros"], filas };
    }
    case "ingresos_medio": {
      const f = await resumen(desde, hasta, p.supervisor);
      const total = f.reduce((s, d) => s + Number(d.ingresos), 0);
      const filas = MEDIOS_INGRESO.map((m) => {
        const t = f.reduce((s, d) => s + Number(d[m]), 0);
        return [MEDIO_LABEL[m], n2(t), total > 0 ? `${((t / total) * 100).toFixed(1)}%` : "0%"];
      });
      filas.push(["TOTAL", n2(total), "100%"]);
      return { titulo: "Ingresos por medio de pago", subtitulo: periodo, columnas: ["Medio de pago", "Ingresos", "Participación"], filas };
    }
    case "gastos_categoria": {
      const { data, error } = await db.rpc("gastos_por_categoria", { p_desde: desde, p_hasta: hasta, p_supervisor: p.supervisor });
      if (error) throw new Error(error.message);
      const f = (data ?? []) as { categoria: string; total: number; cantidad: number }[];
      const total = f.reduce((s, x) => s + Number(x.total), 0);
      const filas: (string | number)[][] = f.map((x) => [CATEGORIA_LABEL[x.categoria as CategoriaGasto] ?? x.categoria, Number(x.cantidad), n2(x.total), total > 0 ? `${((Number(x.total) / total) * 100).toFixed(1)}%` : "0%"]);
      filas.push(["TOTAL", f.reduce((s, x) => s + Number(x.cantidad), 0), n2(total), "100%"]);
      return { titulo: "Gastos por categoría", subtitulo: periodo, columnas: ["Categoría", "Cantidad", "Importe", "Participación"], filas };
    }
    case "registros_supervisor": {
      const { data, error } = await db.rpc("rendimiento_supervisores", { p_desde: desde, p_hasta: hasta });
      if (error) throw new Error(error.message);
      const f = (data ?? []) as { nombre: string; registros: number; cerrados: number; ingresos: number; gastos: number; saldo: number }[];
      return {
        titulo: "Registros por supervisor", subtitulo: periodo,
        columnas: ["Supervisor", "Registros", "Cerrados", "Ingresos", "Gastos", "Saldo"],
        filas: f.map((x) => [x.nombre, Number(x.registros), Number(x.cerrados), n2(x.ingresos), n2(x.gastos), n2(x.saldo)]),
      };
    }
    case "comparacion_mensual": {
      const meses = [p.mes];
      for (let i = 0; i < 5; i++) meses.unshift(mesAnterior(meses[0]));
      const f = await resumen(rangoMes(meses[0]).desde, hasta, p.supervisor);
      let previo = 0;
      const filas = meses.map((m, i) => {
        const x = f.filter((d) => d.dia.startsWith(m));
        const ing = x.reduce((s, d) => s + Number(d.ingresos), 0);
        const gas = x.reduce((s, d) => s + Number(d.gastos), 0);
        const variacion = i > 0 && previo > 0 ? `${(((ing - previo) / previo) * 100).toFixed(1)}%` : "—";
        previo = ing;
        return [nombreMes(m), n2(ing), n2(gas), n2(ing - gas), variacion];
      });
      return { titulo: "Comparación mensual", subtitulo: `Hasta ${periodo}`, columnas: ["Mes", "Ingresos", "Gastos", "Saldo", "Variación de ingresos"], filas };
    }
    case "historial_modificaciones": {
      type A = { creado_en: string; accion: string; entidad: string | null; entidad_id: string | null; motivo: string | null; anterior: unknown; nuevo: unknown; usuario: { nombre: string } | null };
      const a = await todas<A>((x, y) =>
        db.from("auditoria").select("creado_en,accion,entidad,entidad_id,motivo,anterior,nuevo,usuario:perfiles(nombre)")
          .in("entidad", ["registros_diarios", "gastos"]).gte("creado_en", inicioDiaISO(desde)).lte("creado_en", finDiaISO(hasta))
          .order("creado_en").range(x, y) as unknown as PromiseLike<{ data: A[] | null; error: { message: string } | null }>);
      return {
        titulo: "Historial de modificaciones financieras", subtitulo: periodo,
        columnas: ["Fecha", "Usuario", "Operación", "Registro", "Motivo", "Valor anterior", "Valor nuevo"],
        filas: a.map((r) => [fmtFechaHora(r.creado_en), r.usuario?.nombre ?? "", r.accion, `${r.entidad ?? ""} ${r.entidad_id?.slice(0, 8) ?? ""}`.trim(), r.motivo ?? "", resumenJson(r.anterior), resumenJson(r.nuevo)]),
      };
    }
    case "asistencia": {
      type A = { fecha: string; entrada: string | null; salida: string | null; minutos_tardanza: number; minutos_salida_anticipada: number; estado: string; origen: string; colaborador: { nombres: string; apellidos: string } | null };
      const a = await todas<A>((x, y) =>
        db.from("asistencias").select("fecha,entrada,salida,minutos_tardanza,minutos_salida_anticipada,estado,origen,colaborador:colaboradores(nombres,apellidos)")
          .gte("fecha", desde).lte("fecha", hasta).order("fecha").range(x, y) as unknown as PromiseLike<{ data: A[] | null; error: { message: string } | null }>);
      return {
        titulo: "Reporte de asistencia", subtitulo: periodo,
        columnas: ["Fecha", "Colaborador", "Entrada", "Salida", "Min. tarde", "Min. salida antic.", "Estado", "Origen"],
        filas: a.map((r) => [fmtFecha(r.fecha), r.colaborador ? `${r.colaborador.apellidos}, ${r.colaborador.nombres}` : "", fmtHora(r.entrada), fmtHora(r.salida), r.minutos_tardanza, r.minutos_salida_anticipada, r.estado, r.origen]),
      };
    }
    case "tardanzas": {
      const { data, error } = await db.rpc("resumen_asistencia_mensual", { p_mes: `${p.mes}-01` });
      if (error) throw new Error(error.message);
      const f = (data ?? []) as { nombre: string; dias_asistidos: number; tardanzas: number; minutos_tardanza: number; salidas_anticipadas: number; minutos_salida_anticipada: number; faltas: number }[];
      return {
        titulo: "Reporte mensual de tardanzas", subtitulo: periodo,
        columnas: ["Colaborador", "Días asistidos", "Tardanzas", "Min. tarde", "Salidas antic.", "Min. antic.", "Faltas"],
        filas: f.map((x) => [x.nombre, x.dias_asistidos, x.tardanzas, x.minutos_tardanza, x.salidas_anticipadas, x.minutos_salida_anticipada, x.faltas]),
      };
    }
    case "justificaciones": {
      type J = { fecha: string; hora_programada: string; hora_real: string; minutos_tardanza: number; motivo: string; origen: string; estado_revision: string; observacion_revision: string | null; colaborador: { nombres: string; apellidos: string } | null };
      const j = await todas<J>((x, y) =>
        db.from("justificaciones_tardanza").select("fecha,hora_programada,hora_real,minutos_tardanza,motivo,origen,estado_revision,observacion_revision,colaborador:colaboradores(nombres,apellidos)")
          .gte("fecha", desde).lte("fecha", hasta).order("fecha").range(x, y) as unknown as PromiseLike<{ data: J[] | null; error: { message: string } | null }>);
      return {
        titulo: "Justificaciones de tardanza", subtitulo: periodo,
        columnas: ["Fecha", "Colaborador", "Programada", "Ingreso real", "Min.", "Motivo", "Vía", "Revisión", "Observación"],
        filas: j.map((r) => [fmtFecha(r.fecha), r.colaborador ? `${r.colaborador.apellidos}, ${r.colaborador.nombres}` : "", r.hora_programada.slice(0, 5), fmtHora(r.hora_real), r.minutos_tardanza, r.motivo, r.origen, r.estado_revision, r.observacion_revision ?? ""]),
      };
    }
    case "permisos": {
      type P = { tipo: string; fecha_solicitud: string; fecha_inicio: string; fecha_fin: string; hora_inicio: string | null; hora_fin: string | null; motivo: string; estado: string; con_goce: boolean | null; comunicado_en: string | null; comunicacion_medio: string | null; colaborador: { nombres: string; apellidos: string } | null };
      const p = await todas<P>((x, y) =>
        db.from("solicitudes_permiso").select("tipo,fecha_solicitud,fecha_inicio,fecha_fin,hora_inicio,hora_fin,motivo,estado,con_goce,comunicado_en,comunicacion_medio,colaborador:colaboradores(nombres,apellidos)")
          .gte("fecha_inicio", desde).lte("fecha_inicio", hasta).order("fecha_inicio").range(x, y) as unknown as PromiseLike<{ data: P[] | null; error: { message: string } | null }>);
      return {
        titulo: "Solicitudes de permiso", subtitulo: periodo,
        columnas: ["Colaborador", "Tipo", "Solicitud", "Inicio", "Fin", "Horas", "Motivo", "Estado", "Goce", "Comunicado"],
        filas: p.map((r) => [r.colaborador ? `${r.colaborador.apellidos}, ${r.colaborador.nombres}` : "", r.tipo, fmtFecha(r.fecha_solicitud), fmtFecha(r.fecha_inicio), fmtFecha(r.fecha_fin), r.hora_inicio ? `${r.hora_inicio.slice(0, 5)}–${r.hora_fin?.slice(0, 5)}` : "", r.motivo, r.estado, r.con_goce === null ? "por definir" : r.con_goce ? "con goce" : "sin goce", r.comunicado_en ? `${r.comunicacion_medio} ${fmtFechaHora(r.comunicado_en)}` : "pendiente"]),
      };
    }
    case "horarios": {
      type H = { vigente_desde: string; solo_fecha: boolean; es_descanso: boolean; hora_entrada: string | null; hora_salida: string | null; descanso_inicio: string | null; descanso_fin: string | null; dias_laborables: number[] | null; motivo: string | null; creado_en: string; colaborador: { nombres: string; apellidos: string } | null };
      const h = await todas<H>((x, y) =>
        db.from("horarios_colaborador").select("vigente_desde,solo_fecha,es_descanso,hora_entrada,hora_salida,descanso_inicio,descanso_fin,dias_laborables,motivo,creado_en,colaborador:colaboradores(nombres,apellidos)")
          .order("creado_en", { ascending: false }).range(x, y) as unknown as PromiseLike<{ data: H[] | null; error: { message: string } | null }>);
      const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
      return {
        titulo: "Historial de horarios por colaborador", subtitulo: "Todas las versiones",
        columnas: ["Registrado", "Colaborador", "Tipo", "Desde", "Entrada", "Salida", "Descanso", "Días", "Motivo"],
        filas: h.map((r) => [fmtFechaHora(r.creado_en), r.colaborador ? `${r.colaborador.apellidos}, ${r.colaborador.nombres}` : "", r.es_descanso ? "Descanso" : r.solo_fecha ? "Solo ese día" : "Regular", fmtFecha(r.vigente_desde), r.hora_entrada?.slice(0, 5) ?? "", r.hora_salida?.slice(0, 5) ?? "", r.descanso_inicio ? `${r.descanso_inicio.slice(0, 5)}–${r.descanso_fin?.slice(0, 5)}` : "", (r.dias_laborables ?? []).map((d) => DIAS[d - 1]).join(" "), r.motivo ?? ""]),
      };
    }
    default:
      throw new Error("Tipo de reporte no válido");
  }
}
