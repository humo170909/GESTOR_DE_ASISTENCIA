"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { assertModulo } from "@/lib/auth/dal";
import { ipCliente } from "@/lib/audit";
import { admin } from "@/lib/supabase/admin";
import { quitarAdjunto, subirAdjunto } from "@/lib/storage";
import { avisoCierre } from "@/lib/telegram/avisos";
import { avisar } from "@/lib/telegram/bots";
import { fmtFecha } from "@/lib/time";
import { CATEGORIAS_GASTO, METODOS_PAGO } from "@/types";

// Todas las escrituras financieras llaman a funciones SQL (security definer) que vuelven a verificar
// el rol del actor, las reglas de cierre y escriben la auditoría. Aquí solo se valida la forma de los datos.

const UUID = z.uuid("Identificador no válido.");
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const BUCKET = "comprobantes";

/** Importe decimal: admite coma o punto; no negativo y acotado. */
const importe = (etiqueta: string) =>
  z.string().transform((v, ctx) => {
    const n = Number((v === "" ? "0" : v).replace(",", "."));
    const error = !Number.isFinite(n) ? "valor no válido." : n < 0 ? "no puede ser negativo." : n > 9_999_999 ? "excede el máximo permitido." : null;
    if (error) {
      ctx.addIssue({ code: "custom", message: `${etiqueta}: ${error}` });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });

const motivo = z.string().trim().max(300);

async function nombreDe(id: string): Promise<string> {
  const { data } = await admin().from("perfiles").select("nombre").eq("id", id).maybeSingle();
  return data?.nombre ?? "Supervisor";
}

function revalidar() {
  revalidatePath("/registro-diario");
  revalidatePath("/dashboard");
}

/** Supervisor: siempre su propio usuario. Administrador: el supervisor elegido. */
function supervisorObjetivo(rol: string, userId: string, enviado: string): string {
  return rol === "supervisor" ? userId : UUID.parse(enviado);
}

// ───────────────────────── Ingresos ─────────────────────────
const ingresosSchema = z.object({
  fecha: FECHA,
  yape_tienda: importe("Yape tienda"),
  yape_virtual: importe("Yape virtual"),
  plin: importe("Plin"),
  tarjeta: importe("Tarjeta"),
  efectivo: importe("Efectivo"),
  observaciones: z.string().trim().max(500, "Las observaciones no pueden superar 500 caracteres."),
  motivo,
});

export async function guardarIngresosAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const d = ingresosSchema.parse({
      fecha: texto(fd, "fecha"),
      yape_tienda: texto(fd, "yape_tienda"),
      yape_virtual: texto(fd, "yape_virtual"),
      plin: texto(fd, "plin"),
      tarjeta: texto(fd, "tarjeta"),
      efectivo: texto(fd, "efectivo"),
      observaciones: texto(fd, "observaciones"),
      motivo: texto(fd, "motivo"),
    });
    const supervisorId = supervisorObjetivo(user.rol, user.id, texto(fd, "supervisor_id"));
    const { error } = await admin().rpc("guardar_ingresos", {
      p_actor: user.id,
      p_fecha: d.fecha,
      p_supervisor: supervisorId,
      p_yape_tienda: d.yape_tienda,
      p_yape_virtual: d.yape_virtual,
      p_plin: d.plin,
      p_tarjeta: d.tarjeta,
      p_efectivo: d.efectivo,
      p_observaciones: d.observaciones,
      p_motivo: d.motivo,
      p_ip: await ipCliente(),
    });
    chequear(error, "registro de ingresos");
    revalidar();
    return { ok: true, message: "Ingresos guardados." };
  });
}

// ───────────────────────── Gastos ─────────────────────────
const gastoSchema = z.object({
  fecha: FECHA,
  descripcion: z.string().trim().min(3, "Describe el gasto.").max(200),
  categoria: z.enum(CATEGORIAS_GASTO, "Selecciona la categoría."),
  importe: importe("Importe").refine((n) => n > 0, "El importe debe ser mayor a 0."),
  responsable: z.string().trim().min(2, "Indica el responsable.").max(100),
  metodo_pago: z.enum(METODOS_PAGO as [string, ...string[]], "Selecciona el método de pago."),
  observaciones: z.string().trim().max(500),
  comprobante: z.string().trim().max(100),
  motivo,
});

export async function registrarGastoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const d = gastoSchema.parse({
      fecha: texto(fd, "fecha"),
      descripcion: texto(fd, "descripcion"),
      categoria: texto(fd, "categoria"),
      importe: texto(fd, "importe"),
      responsable: texto(fd, "responsable"),
      metodo_pago: texto(fd, "metodo_pago"),
      observaciones: texto(fd, "observaciones"),
      comprobante: texto(fd, "comprobante"),
      motivo: texto(fd, "motivo"),
    });

    // Comprobante adjunto (opcional): tipo, tamaño y contenido (firma del archivo) validados en el servidor.
    const ruta = await subirAdjunto(BUCKET, d.fecha, fd.get("archivo"), user.id);

    const supervisorGasto = supervisorObjetivo(user.rol, user.id, texto(fd, "supervisor_id"));
    const { error } = await admin().rpc("registrar_gasto", {
      p_actor: user.id,
      p_fecha: d.fecha,
      p_supervisor: supervisorGasto,
      p_descripcion: d.descripcion,
      p_categoria: d.categoria,
      p_importe: d.importe,
      p_responsable: d.responsable,
      p_metodo: d.metodo_pago,
      p_observaciones: d.observaciones,
      p_comprobante: d.comprobante,
      p_comprobante_path: ruta,
      p_motivo: d.motivo,
      p_ip: await ipCliente(),
    });
    if (error) await quitarAdjunto(BUCKET, ruta); // no dejar archivos huérfanos
    chequear(error, "registro del gasto");
    revalidar();
    return { ok: true, message: "Gasto registrado." };
  });
}

export async function modificarGastoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const d = gastoSchema.omit({ fecha: true }).parse({
      descripcion: texto(fd, "descripcion"),
      categoria: texto(fd, "categoria"),
      importe: texto(fd, "importe"),
      responsable: texto(fd, "responsable"),
      metodo_pago: texto(fd, "metodo_pago"),
      observaciones: texto(fd, "observaciones"),
      comprobante: texto(fd, "comprobante"),
      motivo: texto(fd, "motivo"),
    });
    const { error } = await admin().rpc("modificar_gasto", {
      p_actor: user.id,
      p_gasto: UUID.parse(texto(fd, "gasto_id")),
      p_descripcion: d.descripcion,
      p_categoria: d.categoria,
      p_importe: d.importe,
      p_responsable: d.responsable,
      p_metodo: d.metodo_pago,
      p_observaciones: d.observaciones,
      p_comprobante: d.comprobante,
      p_motivo: d.motivo,
      p_ip: await ipCliente(),
    });
    chequear(error, "modificación del gasto");
    revalidar();
    return { ok: true, message: "Gasto modificado." };
  });
}

const soloMotivo = z.string().trim().min(5, "Indica el motivo (mínimo 5 caracteres).").max(300);

export async function anularGastoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const { error } = await admin().rpc("anular_gasto", {
      p_actor: user.id,
      p_gasto: UUID.parse(texto(fd, "gasto_id")),
      p_motivo: soloMotivo.parse(texto(fd, "motivo")),
      p_ip: await ipCliente(),
    });
    chequear(error, "anulación del gasto");
    revalidar();
    return { ok: true, message: "Gasto anulado (permanece en el historial)." };
  });
}

// ───────────────────────── Cierre diario ─────────────────────────
export async function cerrarRegistroAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const registroId = UUID.parse(texto(fd, "registro_id"));
    const { error } = await admin().rpc("cerrar_registro", {
      p_actor: user.id,
      p_registro: registroId,
      p_ip: await ipCliente(),
    });
    chequear(error, "cierre diario");
    // Aviso a los dos bots (Telegram): cierre del registro diario con sus totales
    const { data: reg } = await admin().from("registros_diarios").select("fecha,supervisor_id,total_ingresos").eq("id", registroId).maybeSingle();
    if (reg) {
      const { data: gs } = await admin().from("gastos").select("importe").eq("registro_id", registroId).eq("estado", "activo");
      const totalGastos = (gs ?? []).reduce((t, g) => t + Number(g.importe), 0);
      avisar(avisoCierre(await nombreDe(reg.supervisor_id), fmtFecha(reg.fecha), Number(reg.total_ingresos), totalGastos, user.nombre));
    }
    revalidar();
    return { ok: true, message: "Cierre presentado. El registro quedó bloqueado." };
  });
}

export async function reabrirRegistroAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const { error } = await admin().rpc("reabrir_registro", {
      p_actor: user.id,
      p_registro: UUID.parse(texto(fd, "registro_id")),
      p_motivo: soloMotivo.parse(texto(fd, "motivo")),
      p_ip: await ipCliente(),
    });
    chequear(error, "reapertura");
    revalidar();
    return { ok: true, message: "Registro reabierto." };
  });
}

export async function anularRegistroAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("registro");
    const { error } = await admin().rpc("anular_registro", {
      p_actor: user.id,
      p_registro: UUID.parse(texto(fd, "registro_id")),
      p_motivo: soloMotivo.parse(texto(fd, "motivo")),
      p_ip: await ipCliente(),
    });
    chequear(error, "anulación del registro");
    revalidar();
    return { ok: true, message: "Registro anulado (permanece en el historial)." };
  });
}
