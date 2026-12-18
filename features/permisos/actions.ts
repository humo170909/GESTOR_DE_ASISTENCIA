"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { assertModulo } from "@/lib/auth/dal";
import { ipCliente } from "@/lib/audit";
import { admin } from "@/lib/supabase/admin";
import { quitarAdjunto, subirAdjunto } from "@/lib/storage";
import { MEDIOS_COMUNICACION, TIPOS_PERMISO } from "@/types";

// Permisos: la supervisora y el administrador crean solicitudes; solo el administrador resuelve;
// ambos pueden registrar la constancia de comunicación. Las reglas las vuelve a aplicar la base de datos.
const UUID = z.uuid("Identificador no válido.");
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const HORA = z.string().regex(/^\d{2}:\d{2}$/, "Hora no válida (HH:MM).").or(z.literal(""));
const BUCKET = "permisos";

const crearSchema = z.object({
  colaborador_id: UUID,
  tipo: z.enum(TIPOS_PERMISO, "Selecciona el tipo de permiso."),
  inicio: FECHA,
  fin: FECHA,
  hora_ini: HORA,
  hora_fin: HORA,
  motivo: z.string().trim().min(5, "Indica el motivo (mínimo 5 caracteres).").max(500),
  observaciones: z.string().trim().max(500),
});

function revalidar() {
  revalidatePath("/permisos");
  revalidatePath("/asistencia");
  revalidatePath("/horarios");
}

export async function crearSolicitudAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("permisos");
    const d = crearSchema.parse({
      colaborador_id: texto(fd, "colaborador_id"),
      tipo: texto(fd, "tipo"),
      inicio: texto(fd, "inicio"),
      fin: texto(fd, "fin") || texto(fd, "inicio"),
      hora_ini: texto(fd, "hora_ini"),
      hora_fin: texto(fd, "hora_fin"),
      motivo: texto(fd, "motivo"),
      observaciones: texto(fd, "observaciones"),
    });
    const ruta = await subirAdjunto(BUCKET, d.inicio, fd.get("documento"), user.id);
    const { error } = await admin().rpc("crear_solicitud_permiso", {
      p_actor: user.id,
      p_colaborador: d.colaborador_id,
      p_tipo: d.tipo,
      p_inicio: d.inicio,
      p_fin: d.fin,
      p_hora_ini: d.hora_ini || null,
      p_hora_fin: d.hora_fin || null,
      p_motivo: d.motivo,
      p_observaciones: d.observaciones,
      p_documento: ruta,
      p_ip: await ipCliente(),
    });
    if (error) await quitarAdjunto(BUCKET, ruta); // sin archivos huérfanos
    chequear(error, "registro de la solicitud");
    revalidar();
    return { ok: true, message: "Solicitud registrada. Queda pendiente de resolución del administrador." };
  });
}

const motivo = (min = 5) => z.string().trim().min(min, `Indica el motivo (mínimo ${min} caracteres).`).max(300);

export async function resolverPermisoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("gestion_asistencia"); // solo administrador
    const estado = z.enum(["aprobado", "rechazado", "observado"]).parse(texto(fd, "estado"));
    const goce = texto(fd, "con_goce");
    const { error } = await admin().rpc("resolver_permiso", {
      p_actor: user.id,
      p_solicitud: UUID.parse(texto(fd, "solicitud_id")),
      p_estado: estado,
      p_motivo: estado === "aprobado" ? texto(fd, "motivo") : motivo().parse(texto(fd, "motivo")),
      p_con_goce: goce === "si" ? true : goce === "no" ? false : null, // "por definir" = null (no se asume)
      p_ip: await ipCliente(),
    });
    chequear(error, "resolución del permiso");
    revalidar();
    return { ok: true, message: "Resolución registrada. Recuerda comunicarla al colaborador y registrar la constancia." };
  });
}

export async function cancelarPermisoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("permisos");
    const { error } = await admin().rpc("cancelar_permiso", {
      p_actor: user.id,
      p_solicitud: UUID.parse(texto(fd, "solicitud_id")),
      p_motivo: motivo().parse(texto(fd, "motivo")),
      p_ip: await ipCliente(),
    });
    chequear(error, "cancelación del permiso");
    revalidar();
    return { ok: true, message: "Solicitud cancelada (permanece en el historial)." };
  });
}

export async function comunicarPermisoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("permisos");
    const { error } = await admin().rpc("comunicar_permiso", {
      p_actor: user.id,
      p_solicitud: UUID.parse(texto(fd, "solicitud_id")),
      p_medio: z.enum(MEDIOS_COMUNICACION, "Selecciona el medio de comunicación.").parse(texto(fd, "medio")),
      p_constancia: z.string().trim().min(5, "Escribe la constancia (mínimo 5 caracteres).").max(300).parse(texto(fd, "constancia")),
      p_ip: await ipCliente(),
    });
    chequear(error, "registro de la comunicación");
    revalidar();
    return { ok: true, message: "Constancia de comunicación registrada." };
  });
}
