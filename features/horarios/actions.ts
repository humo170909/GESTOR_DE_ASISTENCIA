"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { AppError, assertModulo } from "@/lib/auth/dal";
import { ipCliente } from "@/lib/audit";
import { admin } from "@/lib/supabase/admin";

const HORA = z.string().regex(/^\d{2}:\d{2}$/, "Hora no válida (HH:MM).");

const schema = z.object({
  colaborador_id: z.uuid("Selecciona el colaborador."),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Selecciona la fecha afectada."),
  modo: z.enum(["regular", "solo_fecha", "descanso"]),
  entrada: HORA.or(z.literal("")),
  salida: HORA.or(z.literal("")),
  desc_ini: HORA.or(z.literal("")),
  desc_fin: HORA.or(z.literal("")),
  dias: z.array(z.coerce.number().int().min(1).max(7)),
  motivo: z.string().trim().max(300),
});

// Guarda una NUEVA versión del horario (nunca sobrescribe). El rol del actor, el motivo obligatorio
// de las modificaciones y la auditoría (horario anterior/nuevo) los aplica la función SQL guardar_horario.
export async function guardarHorarioColaboradorAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("horarios");
    if (user.rol === "colaborador") throw new AppError("No tienes permiso para modificar horarios."); // el colaborador solo consulta
    const d = schema.parse({
      colaborador_id: texto(fd, "colaborador_id"),
      fecha: texto(fd, "fecha"),
      modo: texto(fd, "modo") || "regular",
      entrada: texto(fd, "entrada"),
      salida: texto(fd, "salida"),
      desc_ini: texto(fd, "desc_ini"),
      desc_fin: texto(fd, "desc_fin"),
      dias: fd.getAll("dias"),
      motivo: texto(fd, "motivo"),
    });
    const { error } = await admin().rpc("guardar_horario", {
      p_actor: user.id,
      p_colaborador: d.colaborador_id,
      p_fecha: d.fecha,
      p_modo: d.modo,
      p_entrada: d.modo === "descanso" ? null : d.entrada || null,
      p_salida: d.modo === "descanso" ? null : d.salida || null,
      p_desc_ini: d.modo === "descanso" ? null : d.desc_ini || null,
      p_desc_fin: d.modo === "descanso" ? null : d.desc_fin || null,
      p_dias: d.modo === "regular" ? d.dias : null,
      p_motivo: d.motivo || null,
      p_ip: await ipCliente(),
    });
    chequear(error, "guardado del horario");
    revalidatePath("/horarios");
    revalidatePath("/asistencia");
    return { ok: true, message: "Horario guardado. El cambio quedó registrado en el historial administrativo." };
  });
}
