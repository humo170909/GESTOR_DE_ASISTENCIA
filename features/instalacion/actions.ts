"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { chequear, ejecutar, texto, type ActionState } from "@/lib/actions";
import { AppError } from "@/lib/auth/dal";
import { guardarLocal } from "@/lib/config/store";
import { admin, supabaseConfigurado } from "@/lib/supabase/admin";
import { auditar } from "@/lib/audit";

/** Rol declarado dentro de una clave JWT de Supabase (las claves nuevas sb_* no son JWT). */
function rolDeClave(clave: string): string | null {
  if (clave.startsWith("sb_secret_")) return "service_role";
  if (clave.startsWith("sb_publishable_")) return "anon";
  try {
    const payload = JSON.parse(Buffer.from(clave.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

const conexionSchema = z.object({
  url: z
    .url("La URL del proyecto no es válida.")
    .refine((u) => u.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)/.test(u), "La URL debe ser https://."),
  anon: z.string().min(20, "Pega la clave anónima (anon / publishable)."),
  service: z.string().min(20, "Pega la clave de servicio (service_role / secret)."),
  app_url: z.url("La URL de la aplicación no es válida."),
});

export async function guardarConexionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    // Una vez configurado, el asistente queda bloqueado: no se puede reemplazar desde la web.
    if (supabaseConfigurado()) throw new AppError("El sistema ya está conectado.");
    const d = conexionSchema.parse({
      url: texto(fd, "url").replace(/\/+$/, ""),
      anon: texto(fd, "anon"),
      service: texto(fd, "service"),
      app_url: texto(fd, "app_url").replace(/\/+$/, ""),
    });
    if (rolDeClave(d.anon) === "service_role") throw new AppError("Pegaste la clave de servicio en el campo de clave anónima.");
    if (rolDeClave(d.service) === "anon") throw new AppError("La clave de servicio no es válida: parece la clave anónima.");

    // 1) La URL y la clave anónima responden
    const res = await fetch(`${d.url}/auth/v1/settings`, { headers: { apikey: d.anon }, signal: AbortSignal.timeout(8000), cache: "no-store" }).catch(() => null);
    if (!res?.ok) throw new AppError("No se pudo conectar: revisa la URL del proyecto y la clave anónima.");

    // 2) La clave de servicio funciona (distinguiendo "faltan tablas" de "clave inválida")
    const sb = createClient(d.url, d.service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await sb.from("perfiles").select("id", { head: true, count: "exact" });
    if (error && !["42P01", "PGRST205"].includes(error.code ?? "")) {
      throw new AppError("La clave de servicio no es válida para este proyecto.");
    }

    try {
      guardarLocal({ SUPABASE_URL: d.url, SUPABASE_ANON_KEY: d.anon, SUPABASE_SERVICE_ROLE_KEY: d.service, APP_URL: d.app_url });
    } catch {
      // Hosting de solo lectura (p. ej. Vercel): la configuración se define con variables de entorno, no desde la web
      throw new AppError("Este servidor no permite guardar la configuración desde la web. Define SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY y APP_URL como variables de entorno y vuelve a desplegar.");
    }
    redirect("/instalacion");
  });
}

const adminSchema = z.object({
  nombre: z.string().min(3, "Ingresa tu nombre completo.").max(100),
  usuario: z.string().regex(/^[a-z0-9._-]{3,30}$/, "Usuario: 3-30 caracteres en minúsculas, números, punto o guion."),
  email: z.email("Correo no válido.").max(120),
  clave: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres.")
    .max(128)
    .regex(/[A-Za-z]/, "La contraseña debe incluir letras.")
    .regex(/[0-9]/, "La contraseña debe incluir números."),
});

export async function crearPrimerAdminAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    if (!supabaseConfigurado()) throw new AppError("Primero conecta la base de datos.");
    const { count, error } = await admin().from("perfiles").select("id", { head: true, count: "exact" });
    if (error) throw new AppError("Faltan las tablas: ejecuta el SQL de database/schema.sql en Supabase.");
    if ((count ?? 0) > 0) throw new AppError("Ya existe un administrador. Inicia sesión.");

    const d = adminSchema.parse({
      nombre: texto(fd, "nombre"),
      usuario: texto(fd, "usuario").toLowerCase(),
      email: texto(fd, "email").toLowerCase(),
      clave: String(fd.get("clave") ?? ""),
    });
    const { data, error: e1 } = await admin().auth.admin.createUser({ email: d.email, password: d.clave, email_confirm: true });
    if (e1 || !data.user) throw new AppError("No se pudo crear la cuenta (¿el correo ya existe en Supabase Auth?).");
    const { error: e2 } = await admin()
      .from("perfiles")
      .insert({ id: data.user.id, usuario: d.usuario, email: d.email, nombre: d.nombre, rol: "administrador" });
    if (e2) {
      await admin().auth.admin.deleteUser(data.user.id);
      chequear(e2, "creación del administrador");
    }
    await auditar({ usuario_id: data.user.id, accion: "instalacion", entidad: "perfiles", entidad_id: data.user.id });
    redirect("/login");
  });
}
