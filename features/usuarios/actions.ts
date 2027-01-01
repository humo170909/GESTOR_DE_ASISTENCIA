"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { AppError, assertModulo } from "@/lib/auth/dal";
import { auditar } from "@/lib/audit";
import { admin } from "@/lib/supabase/admin";

const UUID = z.uuid("Identificador no válido.");
const clave = z
  .string()
  .min(8, "La contraseña debe tener al menos 8 caracteres.")
  .max(128)
  .regex(/[A-Za-z]/, "La contraseña debe incluir letras.")
  .regex(/[0-9]/, "La contraseña debe incluir números.");

const crearSchema = z.object({
  nombre: z.string().min(3, "Ingresa el nombre completo.").max(100),
  usuario: z.string().regex(/^[a-z0-9._-]{3,30}$/, "Usuario: 3-30 caracteres en minúsculas, números, punto, guion."),
  email: z.email("Correo no válido.").max(120),
  rol: z.enum(["administrador", "supervisor", "colaborador"]),
  clave,
});

export async function crearUsuarioAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const actor = await assertModulo("usuarios");
    const d = crearSchema.parse({
      nombre: texto(fd, "nombre"),
      usuario: texto(fd, "usuario").toLowerCase(),
      email: texto(fd, "email").toLowerCase(),
      rol: texto(fd, "rol"),
      clave: String(fd.get("clave") ?? ""),
    });

    const { data: existe } = await admin().from("perfiles").select("id").eq("usuario", d.usuario).maybeSingle();
    if (existe) throw new AppError("Ese nombre de usuario ya está en uso.");

    const { data, error } = await admin().auth.admin.createUser({
      email: d.email,
      password: d.clave,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new AppError(/already|registered/i.test(error?.message ?? "") ? "Ese correo ya está registrado." : "No se pudo crear el usuario.");
    }
    const { error: e2 } = await admin()
      .from("perfiles")
      .insert({ id: data.user.id, usuario: d.usuario, email: d.email, nombre: d.nombre, rol: d.rol });
    if (e2) {
      await admin().auth.admin.deleteUser(data.user.id); // no dejar cuentas huérfanas
      chequear(e2, "creación del perfil");
    }
    await auditar({ usuario_id: actor.id, accion: "crear", entidad: "perfiles", entidad_id: data.user.id, detalle: { usuario: d.usuario, rol: d.rol } });
    revalidatePath("/usuarios");
    return { ok: true, message: "Usuario creado." };
  });
}

export async function actualizarUsuarioAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const actor = await assertModulo("usuarios");
    const id = UUID.parse(texto(fd, "id"));
    const rol = z.enum(["administrador", "supervisor", "colaborador"]).parse(texto(fd, "rol"));
    const activo = texto(fd, "activo") === "on";
    const nombre = z.string().min(3).max(100).parse(texto(fd, "nombre"));

    if (id === actor.id && (rol !== "administrador" || !activo)) {
      throw new AppError("No puedes quitarte el rol de administrador ni desactivar tu propia cuenta.");
    }
    const { data: antes } = await admin().from("perfiles").select("rol,activo,nombre").eq("id", id).maybeSingle();
    const { error } = await admin().from("perfiles").update({ rol, activo, nombre }).eq("id", id);
    chequear(error, "actualización del usuario");
    await auditar({ usuario_id: actor.id, accion: "modificar", entidad: "perfiles", entidad_id: id, anterior: antes, nuevo: { rol, activo, nombre } });
    revalidatePath("/usuarios");
    return { ok: true, message: "Usuario actualizado." };
  });
}

export async function restablecerClaveUsuarioAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const actor = await assertModulo("usuarios");
    const id = UUID.parse(texto(fd, "id"));
    const nueva = clave.parse(String(fd.get("clave") ?? ""));
    const { error } = await admin().auth.admin.updateUserById(id, { password: nueva });
    if (error) throw new AppError("No se pudo cambiar la contraseña.");
    await auditar({ usuario_id: actor.id, accion: "cambio_clave_admin", entidad: "perfiles", entidad_id: id });
    return { ok: true, message: "Contraseña actualizada." };
  });
}
