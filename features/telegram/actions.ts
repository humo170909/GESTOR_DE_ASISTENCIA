"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ejecutar, texto, type ActionState } from "@/lib/actions";
import { AppError, assertModulo } from "@/lib/auth/dal";
import { auditar } from "@/lib/audit";
import { limitar, textoEspera } from "@/lib/limites";
import { explicarError, llamarTelegram } from "@/lib/telegram/envio";
import { cifradoDisponible, credencialesBot, guardarBot, registrarEstado, type Slot } from "@/lib/telegram/bots";

// Solo el administrador. El token llega por el formulario, se valida contra Telegram y se guarda CIFRADO;
// jamás se devuelve al navegador (la interfaz solo recibe una versión enmascarada).
const slotSchema = z.coerce.number().int().min(1).max(2) as unknown as z.ZodType<Slot>;
const TOKEN = /^\d{6,}:[A-Za-z0-9_-]{30,}$/;
const CHAT = /^-?\d{4,20}$/;

/** Probar / detectar / guardar llaman a la API de Telegram: máx. 10 por minuto y administrador. */
async function limitarTelegram(usuarioId: string) {
  const l = await limitar(`tg:${usuarioId}`, 10, 60);
  if (!l.permitido) throw new AppError(`Demasiadas operaciones con Telegram. Espera ${textoEspera(l.reintentarSeg)}.`);
}

function exigirCifrado() {
  if (!cifradoDisponible()) {
    throw new AppError("Falta la clave de cifrado (variable de entorno TELEGRAM_ENCRYPTION_KEY, mínimo 32 caracteres). Configúrala en el servidor y reinicia.");
  }
}

export async function guardarBotAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("configuracion");
    exigirCifrado();
    await limitarTelegram(user.id);
    const slot = slotSchema.parse(texto(fd, "slot"));
    const nombre = z.string().trim().min(2, "El nombre de la integración debe tener al menos 2 caracteres.").max(40).parse(texto(fd, "nombre"));
    const chatId = z.string().trim().refine((v) => v === "" || CHAT.test(v), "El Chat ID debe ser numérico (los grupos empiezan con -).").parse(texto(fd, "chat_id"));
    const activo = fd.get("activo") === "on";
    const tokenIngresado = texto(fd, "token");

    const actual = await credencialesBot(slot);
    if (!actual && !tokenIngresado) throw new AppError("Ingresa el token del bot (se obtiene con @BotFather).");
    if (tokenIngresado && !TOKEN.test(tokenIngresado)) throw new AppError("El token no tiene el formato de @BotFather (ej.: 123456789:AA...).");
    if (activo && !chatId) throw new AppError("Para activar el bot indica el Chat ID (puedes usar «Detectar Chat ID» tras guardar el token).");

    // Un token nuevo se valida contra Telegram antes de guardarlo
    let username: string | null = null;
    if (tokenIngresado) {
      const yo = await llamarTelegram<{ username: string }>(tokenIngresado, "getMe");
      if (!yo.ok || !yo.result) throw new AppError(explicarError(yo.description));
      username = yo.result.username;
    }
    await guardarBot(slot, { nombre, tokenNuevo: tokenIngresado || null, chatId, activo, username });

    await auditar({
      usuario_id: user.id,
      accion: actual ? "actualizar_bot_telegram" : "configurar_bot_telegram",
      entidad: "configuracion",
      entidad_id: `telegram_bot_${slot}`,
      // Sin tokens en la auditoría: solo qué cambió
      detalle: { nombre, chat_id: chatId || null, activo, token_actualizado: !!tokenIngresado },
    });
    revalidatePath("/configuracion");
    return { ok: true, message: `${nombre} guardado.${tokenIngresado ? ` Bot @${username}.` : ""} Usa «Probar conexión» para verificarlo.` };
  });
}

export async function probarBotAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const user = await assertModulo("configuracion");
    exigirCifrado();
    await limitarTelegram(user.id);
    const slot = slotSchema.parse(texto(fd, "slot"));
    const bot = await credencialesBot(slot);
    if (!bot) throw new AppError("Este bot aún no tiene token guardado.");
    if (!bot.chatId) throw new AppError("Falta el Chat ID de este bot.");

    const yo = await llamarTelegram<{ username: string }>(bot.token, "getMe");
    if (!yo.ok) {
      const msg = explicarError(yo.description);
      await registrarEstado(slot, "error", msg);
      revalidatePath("/configuracion");
      throw new AppError(msg);
    }
    const envio = await llamarTelegram(bot.token, "sendMessage", {
      chat_id: bot.chatId,
      text: `✅ Conexión de prueba — KRD IMPORTACIONES\nIntegración: ${bot.nombre}\nRecibirás aquí los avisos de asistencia y del registro diario.`,
    });
    if (!envio.ok) {
      const msg = explicarError(envio.description);
      await registrarEstado(slot, "error", msg, yo.result?.username ?? null);
      revalidatePath("/configuracion");
      throw new AppError(msg);
    }
    await registrarEstado(slot, "conectado", null, yo.result?.username ?? null);
    await auditar({ usuario_id: user.id, accion: "probar_bot_telegram", entidad: "configuracion", entidad_id: `telegram_bot_${slot}`, detalle: { ok: true } });
    revalidatePath("/configuracion");
    return { ok: true, message: `Conexión correcta: se envió un mensaje de prueba a ${bot.nombre}.` };
  });
}

/** Lista los chats que le escribieron al bot (para conocer el Chat ID sin herramientas externas). */
export async function detectarChatsAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return ejecutar(async () => {
    const usuario = await assertModulo("configuracion");
    exigirCifrado();
    await limitarTelegram(usuario.id);
    const slot = slotSchema.parse(texto(fd, "slot"));
    const bot = await credencialesBot(slot);
    if (!bot) throw new AppError("Primero guarda el token de este bot.");
    const r = await llamarTelegram<{ message?: { chat: { id: number; type: string; first_name?: string; title?: string; username?: string } } }[]>(bot.token, "getUpdates", { limit: 50, timeout: 0 });
    if (!r.ok) throw new AppError(explicarError(r.description));
    const chats = new Map<number, string>();
    for (const u of r.result ?? []) {
      const c = u.message?.chat;
      if (c) chats.set(c.id, c.title ?? c.first_name ?? (c.username ? `@${c.username}` : c.type));
    }
    if (chats.size === 0) throw new AppError("Aún no hay mensajes: escribe /start a tu bot en Telegram (o agrégalo al grupo y escribe algo) y vuelve a pulsar.");
    return { ok: true, message: `Chat ID detectado: ${[...chats].map(([id, n]) => `${id} (${n})`).join(" · ")}` };
  });
}
