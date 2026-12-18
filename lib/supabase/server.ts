import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { valor } from "@/lib/config/store";
import { OPCIONES_COOKIE_SESION, cookieSegura } from "./cookies";

/** Cliente ligado a las cookies de sesión del usuario (Auth). */
export async function supabaseServer() {
  const url = valor("SUPABASE_URL");
  const anon = valor("SUPABASE_ANON_KEY");
  if (!url || !anon) throw new Error("Supabase no está configurado.");
  const store = await cookies();
  return createServerClient(url, anon, {
    cookieOptions: OPCIONES_COOKIE_SESION,
    cookies: {
      getAll: () => store.getAll(),
      setAll(lista) {
        try {
          lista.forEach(({ name, value, options }) => store.set(name, value, cookieSegura(options)));
        } catch {
          // Llamado desde un Server Component: el proxy ya refresca la sesión.
        }
      },
    },
  });
}
