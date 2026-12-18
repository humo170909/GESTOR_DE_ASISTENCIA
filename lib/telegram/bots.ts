import "server-only";
import { after } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { cifrarToken, derivarClave, descifrarToken, enmascarar } from "./cifrado";
import { enviarATodos, type BotDestino } from "./envio";

// Dos bots independientes (slot 1 y 2). Cada uno se guarda en `configuracion` (clave telegram_bot_N) con el token CIFRADO.
// Los tokens solo existen descifrados dentro de funciones del servidor; nada de aquí llega al navegador.
export type Slot = 1 | 2;
export type EstadoBot = "sin_probar" | "conectado" | "error";

type Guardado = {
  nombre: string;
  token: string; // cifrado
  chat_id: string;
  activo: boolean;
  estado: EstadoBot;
  error: string | null;
  probado_en: string | null;
  username: string | null;
};

/** Lo único que ve la interfaz: sin el token (solo una versión enmascarada). */
export type VistaBot = {
  slot: Slot;
  nombre: string;
  tokenEnmascarado: string | null;
  chatId: string;
  activo: boolean;
  estado: EstadoBot;
  error: string | null;
  probadoEn: string | null;
  username: string | null;
};

const clave = (slot: Slot) => `telegram_bot_${slot}`;
export const SLOTS: Slot[] = [1, 2];

export function cifradoDisponible(): boolean {
  try {
    derivarClave(process.env.TELEGRAM_ENCRYPTION_KEY);
    return true;
  } catch {
    return false;
  }
}
const llave = () => derivarClave(process.env.TELEGRAM_ENCRYPTION_KEY);

async function leer(slot: Slot): Promise<Guardado | null> {
  const { data } = await admin().from("configuracion").select("valor").eq("clave", clave(slot)).maybeSingle();
  return (data?.valor as Guardado | undefined) ?? null;
}

async function escribir(slot: Slot, g: Guardado): Promise<void> {
  const { error } = await admin().from("configuracion").upsert({ clave: clave(slot), valor: g });
  if (error) throw new Error(`No se pudo guardar la configuración del bot ${slot}.`);
}

function tokenDe(g: Guardado | null): string | null {
  if (!g?.token || !cifradoDisponible()) return null;
  const t = descifrarToken(g.token, llave());
  if (!t) console.error(`[telegram] el token del bot no se pudo descifrar (clave distinta o dato alterado)`); // sin datos del token
  return t;
}

/** Datos para pintar las tarjetas: nunca incluye el token completo. */
export async function vistaBots(): Promise<VistaBot[]> {
  return Promise.all(
    SLOTS.map(async (slot) => {
      const g = await leer(slot);
      const t = tokenDe(g);
      return {
        slot,
        nombre: g?.nombre ?? `Bot ${slot}`,
        tokenEnmascarado: t ? enmascarar(t) : g?.token ? "•••• (no se puede leer: revisa la clave de cifrado)" : null,
        chatId: g?.chat_id ?? "",
        activo: g?.activo ?? false,
        estado: g?.estado ?? "sin_probar",
        error: g?.error ?? null,
        probadoEn: g?.probado_en ?? null,
        username: g?.username ?? null,
      };
    }),
  );
}

/** Uso interno del servidor (acciones de prueba): token descifrado del bot, o null. */
export async function credencialesBot(slot: Slot): Promise<{ token: string; chatId: string; nombre: string } | null> {
  const g = await leer(slot);
  const token = tokenDe(g);
  return g && token ? { token, chatId: g.chat_id, nombre: g.nombre } : null;
}

export async function guardarBot(
  slot: Slot,
  d: { nombre: string; tokenNuevo: string | null; chatId: string; activo: boolean; username: string | null },
): Promise<void> {
  const actual = await leer(slot);
  const token = d.tokenNuevo ? cifrarToken(d.tokenNuevo, llave()) : actual?.token;
  if (!token) throw new Error("Falta el token.");
  const cambioCredenciales = !!d.tokenNuevo || (actual?.chat_id ?? "") !== d.chatId;
  await escribir(slot, {
    nombre: d.nombre,
    token,
    chat_id: d.chatId,
    activo: d.activo,
    // Si cambian las credenciales, el estado anterior ya no es válido hasta volver a probar
    estado: cambioCredenciales ? "sin_probar" : (actual?.estado ?? "sin_probar"),
    error: cambioCredenciales ? null : (actual?.error ?? null),
    probado_en: cambioCredenciales ? null : (actual?.probado_en ?? null),
    username: d.username ?? actual?.username ?? null,
  });
}

export async function registrarEstado(slot: Slot, estado: EstadoBot, error: string | null, username?: string | null): Promise<void> {
  const g = await leer(slot);
  if (!g) return;
  await escribir(slot, { ...g, estado, error, probado_en: new Date().toISOString(), username: username ?? g.username });
}

/** Bots activos y completos (token + Chat ID), con su token descifrado. */
async function botsActivos(): Promise<(BotDestino & { estado: EstadoBot })[]> {
  const out: (BotDestino & { estado: EstadoBot })[] = [];
  for (const slot of SLOTS) {
    const g = await leer(slot);
    if (!g?.activo || !g.chat_id) continue;
    const token = tokenDe(g);
    if (token) out.push({ slot, nombre: g.nombre, token, chatId: g.chat_id, estado: g.estado });
  }
  return out;
}

/** Envía el aviso a todos los bots activos, en paralelo; actualiza el estado de cada bot si cambió. */
export async function enviarAviso(texto: string): Promise<void> {
  try {
    if (!cifradoDisponible()) return;
    const bots = await botsActivos();
    if (!bots.length) return;
    const resultados = await enviarATodos(bots, texto);
    for (const r of resultados) {
      const antes = bots.find((b) => b.slot === r.slot)?.estado;
      if (!r.ok) await registrarEstado(r.slot as Slot, "error", r.error ?? "Error de envío");
      else if (antes !== "conectado") await registrarEstado(r.slot as Slot, "conectado", null);
    }
  } catch (e) {
    console.error("[telegram] aviso no enviado:", e instanceof Error ? e.message.slice(0, 120) : "error");
  }
}

/** Programa el aviso para DESPUÉS de responder al usuario (no lo hace esperar ni se pierde al terminar la petición). */
export function avisar(texto: string): void {
  try {
    after(() => enviarAviso(texto));
  } catch {
    void enviarAviso(texto); // fuera de una petición (scripts)
  }
}
