"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { ipCliente } from "@/lib/audit";
import { horarioDeFecha, toleranciaActual } from "@/lib/asistencia/core";
import { ESTADOS_REGISTRO, prepararCambio, SIN_HORAS } from "@/lib/asistencia/evaluacion";
import type { RegistroAsistencia } from "@/lib/asistencia/puntualidad";
import { AppError, assertModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { fmtHora, horaAMinutos, hoyLima } from "@/lib/time";
import { FECHA, HORA, UUID } from "@/lib/validacion";

const HORA_OPCIONAL = HORA.or(z.literal(""));
const schema = z.object({
  colaborador_id: UUID,
  fecha: FECHA,
  entrada: HORA_OPCIONAL,
  salida: HORA_OPCIONAL,
  estado: z.enum(ESTADOS_REGISTRO, "Selecciona el estado."),
  observacion: z.string().trim().max(300),
  motivo: z.string().trim().max(300, "El motivo no puede superar 300 caracteres."),
  // Lo que el usuario veía como "registro original": si cambió mientras tanto, no se sobrescribe
  previo_entrada: HORA_OPCIONAL,
  previo_salida: HORA_OPCIONAL,
  previo_estado: z.string().max(20),
});

/**
 * Registra o corrige la asistencia de un día. Los permisos por rol, el motivo obligatorio y la auditoría
 * (valor anterior y nuevo, en la misma transacción) los aplica la función SQL modificar_asistencia.
 */
export async function modificarAsistenciaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("modificar_asistencia");
    const d = schema.parse(Object.fromEntries(Object.keys(schema.shape).map((k) => [k, texto(fd, k)])));
    if (d.fecha > hoyLima()) throw new AppError("No se puede registrar asistencia en una fecha futura.");
    if (d.salida && !d.entrada) throw new AppError("Para indicar la salida registra también la entrada.");
    if (d.salida && horaAMinutos(d.salida) <= horaAMinutos(d.entrada)) throw new AppError("La salida debe ser posterior a la entrada.");
    if (SIN_HORAS.includes(d.estado) && (d.entrada || d.salida)) throw new AppError("Ese estado no admite horas de entrada ni de salida.");
    if (d.estado === "presente" && !d.entrada) throw new AppError("Indica la hora de entrada.");

    const { data, error } = await admin().from("asistencias").select("*").eq("colaborador_id", d.colaborador_id).eq("fecha", d.fecha).maybeSingle();
    chequear(error, "lectura del registro");
    const previo = data as RegistroAsistencia | null;
    const hora = (iso: string | null | undefined) => (iso ? fmtHora(iso) : "");
    if (d.previo_estado !== (previo?.estado ?? "") || d.previo_entrada !== hora(previo?.entrada) || d.previo_salida !== hora(previo?.salida)) {
      throw new AppError("El registro cambió mientras lo editabas. Cierra la ventana y vuelve a abrirla.");
    }

    const fila = prepararCambio(previo, await horarioDeFecha(d.colaborador_id, d.fecha), await toleranciaActual(), d);
    const { error: e } = await admin().rpc("modificar_asistencia", {
      p_actor: user.id,
      p_colaborador: d.colaborador_id,
      p_fecha: d.fecha,
      p_datos: fila,
      p_previo: previo ? { entrada: previo.entrada, salida: previo.salida, estado: previo.estado } : null,
      p_motivo: d.motivo || null,
      p_ip: await ipCliente(),
    });
    if (e?.code === "PGRST202") throw new AppError("Falta ejecutar la migración 009 en Supabase para poder modificar registros.");
    chequear(e, "modificación de la asistencia");
    for (const ruta of ["/asistencia", "/tardanzas", "/reportes"]) revalidatePath(ruta);
    return { ok: true, message: previo ? "Registro modificado. El valor anterior quedó en la auditoría." : "Registro guardado y auditado." };
  });
}
