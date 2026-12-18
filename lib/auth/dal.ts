import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { admin, supabaseConfigurado } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { ACCESO, inicioPara, type Modulo } from "./permissions";
import type { SessionUser } from "@/types";

/** Error con mensaje seguro para mostrar al usuario. */
export class AppError extends Error {}

/** Usuario autenticado y activo, verificado contra Supabase Auth (no contra la cookie sola). */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  if (!supabaseConfigurado()) return null;
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: perfil } = await admin()
    .from("perfiles")
    .select("id,usuario,email,nombre,rol,activo")
    .eq("id", data.user.id)
    .maybeSingle();
  if (!perfil || !perfil.activo) return null;
  return perfil as SessionUser;
});

/** Para páginas: exige sesión y acceso al módulo; si no, redirige. */
export async function requireModulo(modulo: Modulo): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  if (!ACCESO[modulo].includes(user.rol)) redirect(inicioPara(user.rol));
  return user;
}

/** Para Server Actions y Route Handlers: lanza AppError en vez de redirigir. */
export async function assertModulo(modulo: Modulo): Promise<SessionUser> {
  const user = await getUser();
  if (!user) throw new AppError("Tu sesión expiró. Vuelve a iniciar sesión.");
  if (!ACCESO[modulo].includes(user.rol)) throw new AppError("No tienes permiso para realizar esta acción.");
  return user;
}
