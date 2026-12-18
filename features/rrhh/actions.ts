"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { assertModulo, AppError } from "@/lib/auth/dal";
import { auditar } from "@/lib/audit";
import { evaluarEntrada, horarioDeFecha, marcarEntrada, marcarSalida, toleranciaActual } from "@/lib/asistencia/core";
import { admin } from "@/lib/supabase/admin";
import { horaAMinutos } from "@/lib/time";

const HORA = z.string().regex(/^\d{2}:\d{2}$/, "Hora no válida (HH:MM).");
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const UUID = z.uuid("Identificador no válido.");

// ───────────────────────── Colaboradores ─────────────────────────
// El horario ya no se asigna aquí: cada colaborador tiene sus propias versiones de horario (módulo Horarios).
const colabSchema = z.object({
  nombres: z.string().min(2, "Ingresa los nombres.").max(80),
  apellidos: z.string().min(2, "Ingresa los apellidos.").max(80),
  dni: z.string().regex(/^\d{8}$/, "El DNI debe tener 8 dígitos."),
  cargo: z.string().min(2, "Ingresa el cargo.").max(80),
  area: z.string().min(2, "Ingresa el área.").max(80),
  fecha_ingreso: FECHA,
  estado_laboral: z.enum(["activo", "suspendido", "cesado"]),
  perfil_id: UUID.nullable(),
});

function leerColaborador(fd: FormData) {
  return colabSchema.parse({
    nombres: texto(fd, "nombres"),
    apellidos: texto(fd, "apellidos"),
    dni: texto(fd, "dni"),
    cargo: texto(fd, "cargo"),
    area: texto(fd, "area"),
    fecha_ingreso: texto(fd, "fecha_ingreso"),
    estado_laboral: texto(fd, "estado_laboral") || "activo",
    perfil_id: texto(fd, "perfil_id") || null,
  });
}

export async function guardarColaboradorAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("colaboradores"); // solo administrador
    const datos = leerColaborador(fd);
    const id = texto(fd, "id");
    if (id) {
      UUID.parse(id);
      const { data: antes } = await admin().from("colaboradores").select("*").eq("id", id).maybeSingle();
      const { error } = await admin().from("colaboradores").update(datos).eq("id", id);
      chequear(error, "actualización del colaborador");
      await auditar({ usuario_id: user.id, accion: "modificar", entidad: "colaboradores", entidad_id: id, anterior: antes, nuevo: datos });
    } else {
      const { data, error } = await admin().from("colaboradores").insert(datos).select("id").single();
      chequear(error, "creación del colaborador");
      await auditar({ usuario_id: user.id, accion: "crear", entidad: "colaboradores", entidad_id: data?.id, detalle: { dni: datos.dni } });
    }
    revalidatePath("/colaboradores");
    return { ok: true, message: "Colaborador guardado." };
  });
}

// ───────────────────────── Tolerancia (administrador) ─────────────────────────
export async function guardarToleranciaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("configuracion");
    const minutos = z.coerce
      .number("Ingresa los minutos de tolerancia.")
      .int("Debe ser un número entero.")
      .min(0, "La tolerancia no puede ser negativa.")
      .max(120, "La tolerancia máxima es de 120 minutos.")
      .parse(texto(fd, "minutos"));
    const anterior = await toleranciaActual();
    const { error } = await admin().from("configuracion").upsert({ clave: "tolerancia_tardanza", valor: { minutos } });
    chequear(error, "guardado de la tolerancia");
    await auditar({
      usuario_id: user.id,
      accion: "configurar_tolerancia",
      entidad: "configuracion",
      entidad_id: "tolerancia_tardanza",
      anterior: anterior === null ? null : { minutos: anterior },
      nuevo: { minutos },
    });
    revalidatePath("/configuracion");
    revalidatePath("/tardanzas");
    return { ok: true, message: `Tolerancia establecida en ${minutos} minuto(s).` };
  });
}

// ───────────────────────── Asistencia propia ─────────────────────────
async function colaboradorPropio(userId: string): Promise<string> {
  const { data } = await admin().from("colaboradores").select("id").eq("perfil_id", userId).maybeSingle();
  if (!data) throw new AppError("Tu usuario no está asociado a un colaborador. Contacta al administrador.");
  return data.id;
}

export async function marcarMiEntradaAction(): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("asistencia");
    const r = await marcarEntrada(await colaboradorPropio(user.id), "web"); // siempre a nombre propio
    await auditar({ usuario_id: user.id, accion: "asistencia_entrada", entidad: "asistencias", detalle: { origen: "web", ok: r.ok } });
    revalidatePath("/asistencia");
    return {
      ok: r.ok,
      error: r.ok ? undefined : r.mensaje,
      message: r.ok ? r.mensaje : undefined,
      // La interfaz abre la ventana "Justificación de tardanza" cuando llega este dato
      extra: r.tardanza ? { asistenciaId: r.tardanza.asistenciaId, minutos: r.tardanza.minutos, programada: r.tardanza.programada, hora: r.tardanza.hora } : undefined,
    };
  });
}

export async function marcarMiSalidaAction(): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("asistencia");
    const r = await marcarSalida(await colaboradorPropio(user.id), "web");
    await auditar({ usuario_id: user.id, accion: "asistencia_salida", entidad: "asistencias", detalle: { origen: "web", ok: r.ok } });
    revalidatePath("/asistencia");
    return { ok: r.ok, error: r.ok ? undefined : r.mensaje, message: r.ok ? r.mensaje : undefined };
  });
}

// ───────────────────────── Gestión de asistencia (administrador) ─────────────────────────
const manualSchema = z.object({
  colaborador_id: UUID,
  fecha: FECHA,
  entrada: HORA.or(z.literal("")),
  salida: HORA.or(z.literal("")),
  estado: z.enum(["presente", "falta", "permiso", "descanso", "vacaciones", "justificado"]),
  observacion: z.string().max(300),
});

export async function registrarAsistenciaManualAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("gestion_asistencia"); // solo administrador
    const d = manualSchema.parse({
      colaborador_id: texto(fd, "colaborador_id"),
      fecha: texto(fd, "fecha"),
      entrada: texto(fd, "entrada"),
      salida: texto(fd, "salida"),
      estado: texto(fd, "estado"),
      observacion: texto(fd, "observacion"),
    });
    if (d.entrada && d.salida && horaAMinutos(d.salida) <= horaAMinutos(d.entrada)) {
      throw new AppError("La salida debe ser posterior a la entrada.");
    }
    const h = await horarioDeFecha(d.colaborador_id, d.fecha);
    const ev = d.entrada ? evaluarEntrada(h, await toleranciaActual(), horaAMinutos(d.entrada)) : null;
    const anticipada = d.salida && ev?.programadaSalida ? Math.max(0, horaAMinutos(ev.programadaSalida) - horaAMinutos(d.salida)) : 0;
    const iso = (hhmm: string) => `${d.fecha}T${hhmm}:00-05:00`;
    const estado = d.entrada && d.estado === "presente" ? (ev?.evaluacion === "tarde" ? "tarde" : "presente") : d.estado;

    const { data: antes } = await admin().from("asistencias").select("*").eq("colaborador_id", d.colaborador_id).eq("fecha", d.fecha).maybeSingle();
    const fila = {
      colaborador_id: d.colaborador_id,
      fecha: d.fecha,
      hora_programada_entrada: ev?.programadaEntrada ?? null,
      hora_programada_salida: ev?.programadaSalida ?? null,
      entrada: d.entrada ? iso(d.entrada) : null,
      salida: d.salida ? iso(d.salida) : null,
      minutos_tardanza: ev?.minutos ?? 0,
      minutos_salida_anticipada: anticipada,
      tolerancia_aplicada: ev?.tolerancia ?? null,
      evaluacion: ev?.evaluacion ?? null,
      estado,
      origen: "manual",
      observacion: d.observacion || null,
    };
    const { error } = await admin().from("asistencias").upsert(fila, { onConflict: "colaborador_id,fecha" });
    chequear(error, "registro de asistencia");
    await auditar({ usuario_id: user.id, accion: "asistencia_manual", entidad: "asistencias", entidad_id: d.colaborador_id, anterior: antes, nuevo: fila, motivo: d.observacion || undefined });
    revalidatePath("/asistencia");
    return { ok: true, message: "Asistencia registrada." };
  });
}

const ausenciaSchema = z
  .object({
    colaborador_id: UUID,
    tipo: z.enum(["descanso", "vacaciones", "justificacion"]),
    fecha_inicio: FECHA,
    fecha_fin: FECHA,
    motivo: z.string().max(300),
  })
  .refine((d) => d.fecha_fin >= d.fecha_inicio, { message: "La fecha final no puede ser anterior a la inicial.", path: ["fecha_fin"] });

/** Descansos, vacaciones y justificaciones administrativas. Los permisos se gestionan en su módulo. */
export async function registrarAusenciaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("gestion_asistencia");
    const d = ausenciaSchema.parse({
      colaborador_id: texto(fd, "colaborador_id"),
      tipo: texto(fd, "tipo"),
      fecha_inicio: texto(fd, "fecha_inicio"),
      fecha_fin: texto(fd, "fecha_fin") || texto(fd, "fecha_inicio"),
      motivo: texto(fd, "motivo"),
    });
    const { error } = await admin().from("ausencias").insert({ ...d, motivo: d.motivo || null, registrado_por: user.id });
    chequear(error, "registro de la ausencia");
    await auditar({ usuario_id: user.id, accion: "ausencia", entidad: "ausencias", entidad_id: d.colaborador_id, nuevo: d });
    revalidatePath("/asistencia");
    return { ok: true, message: "Registrado correctamente." };
  });
}
