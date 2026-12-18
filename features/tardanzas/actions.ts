"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { assertModulo } from "@/lib/auth/dal";
import { ipCliente } from "@/lib/audit";
import { admin } from "@/lib/supabase/admin";

// La justificación NO modifica la tardanza: son registros independientes. Los permisos de quién
// puede justificar (propia / de otros) los vuelve a verificar la función SQL registrar_justificacion.
const UUID = z.uuid("Identificador no válido.");
const motivoTardanza = z.string().trim().min(5, "Indica el motivo de la tardanza (mínimo 5 caracteres).").max(500, "El motivo no puede superar 500 caracteres.");

function revalidar() {
  revalidatePath("/asistencia");
  revalidatePath("/tardanzas");
}

export async function registrarJustificacionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("asistencia");
    const asistenciaId = UUID.parse(texto(fd, "asistencia_id"));
    const motivo = motivoTardanza.parse(texto(fd, "motivo"));
    // El colaborador se obtiene de la asistencia (no se confía en el navegador)
    const { data: a } = await admin()
      .from("asistencias")
      .select("colaborador_id")
      .eq("id", asistenciaId)
      .maybeSingle();
    const { error } = await admin().rpc("registrar_justificacion", {
      p_actor: user.id,
      p_colaborador: a?.colaborador_id ?? null,
      p_asistencia: asistenciaId,
      p_motivo: motivo,
      p_origen: "web",
      p_ip: await ipCliente(),
    });
    chequear(error, "registro de la justificación");
    revalidar();
    return { ok: true, message: "Justificación registrada. Quedó pendiente de revisión." };
  });
}

export async function agregarNotaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("tardanzas"); // administrador y supervisora
    const { error } = await admin().rpc("agregar_nota_justificacion", {
      p_actor: user.id,
      p_justificacion: UUID.parse(texto(fd, "justificacion_id")),
      p_nota: z.string().trim().min(3, "Escribe la nota de seguimiento.").max(500).parse(texto(fd, "nota")),
      p_ip: await ipCliente(),
    });
    chequear(error, "nota de seguimiento");
    revalidar();
    return { ok: true, message: "Nota registrada." };
  });
}

export async function revisarJustificacionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("gestion_asistencia"); // solo administrador
    const { error } = await admin().rpc("revisar_justificacion", {
      p_actor: user.id,
      p_justificacion: UUID.parse(texto(fd, "justificacion_id")),
      p_estado: z.enum(["revisada", "observada"]).parse(texto(fd, "estado")),
      p_observacion: texto(fd, "observacion"),
      p_ip: await ipCliente(),
    });
    chequear(error, "revisión");
    revalidar();
    return { ok: true, message: "Revisión registrada." };
  });
}

export async function modificarJustificacionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("gestion_asistencia");
    const { error } = await admin().rpc("modificar_justificacion", {
      p_actor: user.id,
      p_justificacion: UUID.parse(texto(fd, "justificacion_id")),
      p_motivo_nuevo: motivoTardanza.parse(texto(fd, "motivo")),
      p_motivo_cambio: z.string().trim().min(5, "Indica por qué modificas la justificación (mínimo 5 caracteres).").max(300).parse(texto(fd, "motivo_cambio")),
      p_ip: await ipCliente(),
    });
    chequear(error, "modificación de la justificación");
    revalidar();
    return { ok: true, message: "Justificación modificada y auditada." };
  });
}
