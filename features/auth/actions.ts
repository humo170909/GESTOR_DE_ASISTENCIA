"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { ejecutar, texto, type ActionState } from "@/lib/actions";
import { AppError, getUser } from "@/lib/auth/dal";
import { inicioPara } from "@/lib/auth/permissions";
import { auditar } from "@/lib/audit";
import { valor } from "@/lib/config/store";
import { ipCliente } from "@/lib/ip";
import { bloqueoRestante, limitar, reiniciarFallos, registrarFallo, textoEspera } from "@/lib/limites";
import { admin, supabaseConfigurado } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

// ── Protección contra fuerza bruta ──────────────────────────────────────────────────────────────
// Bloqueo PROGRESIVO por cuenta (lo escrito en el formulario, exista o no, para no revelar usuarios) y por IP:
//   cuenta: desde el 5.º fallo → 1, 2, 4, 8… minutos (tope 1 h)   |   IP: desde el 20.º fallo (cubre oficinas con NAT)
// Los fallos se olvidan tras 1 h sin intentos; un acceso correcto reinicia el contador de la cuenta (no el de la IP).
const CUENTA = { umbral: 5, base: 60, max: 3600, ventana: 3600 };
const POR_IP = { umbral: 20, base: 60, max: 3600, ventana: 3600 };
const PISO_FALLO_MS = 700; // todo intento fallido tarda lo mismo: no se distingue "usuario inexistente" de "clave incorrecta"
const MAX_INTENTOS_LEGADO = 5; // respaldo cuando la migración 007 aún no está aplicada
const VENTANA_LEGADO_MIN = 15;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function conPiso<T>(inicio: number, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    unstable_rethrow(e); // redirecciones de Next (acceso correcto): sin retardo
    await dormir(Math.max(0, PISO_FALLO_MS - (Date.now() - inicio)));
    throw e;
  }
}

const loginSchema = z.object({
  identificador: z.string().trim().min(3, "Ingresa tu usuario o correo.").max(120),
  clave: z.string().min(6, "La contraseña debe tener al menos 6 caracteres.").max(128),
});

export async function loginAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    if (!supabaseConfigurado()) {
      throw new AppError("El sistema aún no está configurado. Abre /instalacion para completarlo.");
    }
    const inicio = Date.now();
    const { identificador, clave } = loginSchema.parse({
      identificador: texto(fd, "identificador"),
      clave: String(fd.get("clave") ?? ""),
    });
    const id = identificador.toLowerCase();
    const ip = await ipCliente();
    const claveCuenta = `login:u:${id}`;
    const claveIp = ip ? `login:ip:${ip}` : null;

    return conPiso(inicio, async () => {
      // 1) ¿Bloqueado? (se comprueba ANTES de verificar la contraseña: así un bloqueo no permite adivinar la clave)
      const esperas = await Promise.all([bloqueoRestante(claveCuenta), claveIp ? bloqueoRestante(claveIp) : Promise.resolve(0)]);
      const disponible = esperas[0] !== null;
      const espera = Math.max(esperas[0] ?? 0, esperas[1] ?? 0);
      if (espera > 0) {
        await auditar({ accion: "login_bloqueado", entidad: "login", entidad_id: id, detalle: { espera_seg: espera } });
        throw new AppError(`Demasiados intentos fallidos. Inténtalo de nuevo en ${textoEspera(espera)}.`);
      }
      if (!disponible) {
        // Respaldo (migración 007 pendiente): conteo en la auditoría
        const desde = new Date(Date.now() - VENTANA_LEGADO_MIN * 60_000).toISOString();
        const { count } = await admin().from("auditoria").select("id", { count: "exact", head: true }).eq("accion", "login_fallido").eq("entidad_id", id).gte("creado_en", desde);
        if ((count ?? 0) >= MAX_INTENTOS_LEGADO) {
          throw new AppError(`Demasiados intentos fallidos. Espera ${VENTANA_LEGADO_MIN} minutos e inténtalo de nuevo.`);
        }
      }

      // 2) Resolver usuario → correo (consulta parametrizada) y verificar credenciales con Supabase Auth
      let email = id;
      if (!id.includes("@")) {
        const { data } = await admin().from("perfiles").select("email").eq("usuario", id).maybeSingle();
        email = data?.email ?? "";
      }
      const sb = await supabaseServer();
      const { data, error } = email
        ? await sb.auth.signInWithPassword({ email, password: clave })
        : { data: null, error: new Error("sin usuario") };

      const fallar = async (detalle?: Record<string, unknown>): Promise<never> => {
        await Promise.all([
          registrarFallo(claveCuenta, CUENTA.umbral, CUENTA.base, CUENTA.max, CUENTA.ventana),
          claveIp ? registrarFallo(claveIp, POR_IP.umbral, POR_IP.base, POR_IP.max, POR_IP.ventana) : Promise.resolve(null),
          auditar({ accion: "login_fallido", entidad: "login", entidad_id: id, detalle }),
        ]);
        throw new AppError("Usuario o contraseña incorrectos."); // mismo mensaje y misma duración para todos los fallos
      };
      if (error || !data?.user) return fallar();

      const { data: perfil } = await admin().from("perfiles").select("id,rol,activo").eq("id", data.user.id).maybeSingle();
      if (!perfil || !perfil.activo) {
        await sb.auth.signOut();
        return fallar({ motivo: "sin perfil o inactivo" });
      }

      await reiniciarFallos(claveCuenta);
      await auditar({ usuario_id: perfil.id, accion: "login", entidad: "sesion" });
      redirect(inicioPara(perfil.rol));
    });
  });
}

export async function logoutAction(): Promise<void> {
  const user = await getUser();
  const sb = await supabaseServer();
  await sb.auth.signOut(); // revoca la sesión en Supabase y borra las cookies
  if (user) await auditar({ usuario_id: user.id, accion: "logout", entidad: "sesion" });
  redirect("/login");
}

const emailSchema = z.object({ email: z.email("Ingresa un correo válido.").max(120) });
const MENSAJE_RECUPERACION = "Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.";

export async function recuperarAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    if (!supabaseConfigurado()) throw new AppError("El sistema aún no está configurado.");
    const inicio = Date.now();
    const { email } = emailSchema.parse({ email: texto(fd, "email").toLowerCase() });
    const ip = await ipCliente();

    // Límite por correo (3/h) y por IP (10/h) contra el envío masivo de correos. Al superarlo NO se envía nada,
    // pero la respuesta es idéntica, para no revelar nada ni facilitar la enumeración de cuentas.
    const [porCorreo, porIp] = await Promise.all([limitar(`rec:e:${email}`, 3, 3600), ip ? limitar(`rec:ip:${ip}`, 10, 3600) : Promise.resolve({ permitido: true })]);
    if (porCorreo.permitido && porIp.permitido) {
      const sb = await supabaseServer();
      const base = valor("APP_URL") ?? "http://localhost:3000";
      await sb.auth.resetPasswordForEmail(email, { redirectTo: `${base}/auth/callback?next=/restablecer` });
    }
    await auditar({ accion: "recuperacion_solicitada", entidad: "login", entidad_id: email });
    await dormir(Math.max(0, PISO_FALLO_MS - (Date.now() - inicio))); // misma duración exista o no la cuenta
    return { ok: true, message: MENSAJE_RECUPERACION };
  });
}

const claveSchema = z
  .object({
    clave: z
      .string()
      .min(8, "La contraseña debe tener al menos 8 caracteres.")
      .max(128)
      .regex(/[A-Za-z]/, "Debe incluir letras.")
      .regex(/[0-9]/, "Debe incluir números."),
    confirmar: z.string(),
  })
  .refine((d) => d.clave === d.confirmar, { message: "Las contraseñas no coinciden.", path: ["confirmar"] });

export async function restablecerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await getUser();
    if (!user) throw new AppError("El enlace expiró. Solicita uno nuevo.");
    const { clave } = claveSchema.parse({ clave: String(fd.get("clave") ?? ""), confirmar: String(fd.get("confirmar") ?? "") });
    const sb = await supabaseServer();
    const { error } = await sb.auth.updateUser({ password: clave });
    if (error) throw new AppError("No se pudo actualizar la contraseña. Solicita un nuevo enlace.");
    // Control de sesiones: al cambiar la contraseña se cierran TODAS las demás sesiones de la cuenta (posible intruso)
    await sb.auth.signOut({ scope: "others" }).catch(() => {});
    await auditar({ usuario_id: user.id, accion: "cambio_clave", entidad: "perfiles", entidad_id: user.id });
    redirect(inicioPara(user.rol));
  });
}
