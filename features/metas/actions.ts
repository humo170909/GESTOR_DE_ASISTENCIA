"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { assertModulo } from "@/lib/auth/dal";
import { auditar } from "@/lib/audit";
import { admin } from "@/lib/supabase/admin";
import { isoDiaSemana, rangoMes, sumarDias } from "@/lib/time";

const UUID = z.uuid("Identificador no válido.");

const metaSchema = z.object({
  periodo: z.enum(["diaria", "semanal", "mensual"]),
  fecha_ref: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida."),
  monto: z.coerce.number("Monto no válido.").gt(0, "La meta debe ser mayor a 0.").max(99_999_999),
  supervisor_id: UUID.nullable(),
});

// Las metas se administran solo desde Configuración (administrador) y miden los ingresos del registro diario.
export async function crearMetaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("configuracion");
    const d = metaSchema.parse({
      periodo: texto(fd, "periodo"),
      fecha_ref: texto(fd, "fecha_ref"),
      monto: texto(fd, "monto").replace(",", "."),
      supervisor_id: texto(fd, "supervisor_id") || null,
    });
    let inicio = d.fecha_ref;
    let fin = d.fecha_ref;
    if (d.periodo === "semanal") {
      inicio = sumarDias(d.fecha_ref, -(isoDiaSemana(d.fecha_ref) - 1));
      fin = sumarDias(inicio, 6);
    } else if (d.periodo === "mensual") {
      ({ desde: inicio, hasta: fin } = rangoMes(d.fecha_ref.slice(0, 7)));
    }
    const { data, error } = await admin()
      .from("metas")
      .insert({ periodo: d.periodo, vendedor_id: d.supervisor_id, monto: d.monto, fecha_inicio: inicio, fecha_fin: fin })
      .select("id")
      .single();
    chequear(error, "creación de la meta");
    await auditar({ usuario_id: user.id, accion: "crear", entidad: "metas", entidad_id: data?.id, detalle: { ...d, inicio, fin } });
    revalidatePath("/configuracion");
    return { ok: true, message: "Meta creada." };
  });
}

export async function eliminarMetaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("configuracion");
    const id = UUID.parse(texto(fd, "id"));
    const { error } = await admin().from("metas").delete().eq("id", id);
    chequear(error, "eliminación de la meta");
    await auditar({ usuario_id: user.id, accion: "eliminar", entidad: "metas", entidad_id: id });
    revalidatePath("/configuracion");
    return { ok: true };
  });
}
