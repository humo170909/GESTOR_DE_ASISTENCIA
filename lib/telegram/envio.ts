// Envío a la API de Telegram. Módulo puro (sin dependencias de la app) para poder probarlo de forma aislada.
// Los tokens NUNCA se escriben en logs ni en mensajes de error.

export type BotDestino = { slot: number; nombre: string; token: string; chatId: string };
export type ResultadoEnvio = { slot: number; nombre: string; ok: boolean; error?: string };
type Fetch = typeof fetch;

/** Quita cualquier rastro del token de un texto (por si una respuesta o error lo incluyera). */
export function limpiarError(texto: string, token: string): string {
  return texto.split(token).join("***").slice(0, 300);
}

export async function llamarTelegram<T = unknown>(
  token: string,
  metodo: string,
  cuerpo: Record<string, unknown> = {},
  f: Fetch = fetch,
): Promise<{ ok: boolean; result?: T; description?: string; retryAfter?: number; transitorio?: boolean }> {
  try {
    const res = await f(`https://api.telegram.org/bot${token}/${metodo}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string; parameters?: { retry_after?: number } };
    if (json.ok) return json;
    // 429 = límite de Telegram: se informa cuántos segundos esperar; 5xx = fallo transitorio
    const retryAfter = res.status === 429 ? Math.min(json.parameters?.retry_after ?? 1, 5) : undefined;
    return { ok: false, description: limpiarError(json.description ?? `Error ${res.status}`, token), retryAfter, transitorio: res.status >= 500 };
  } catch {
    // No se registra el error original: la URL del fetch contiene el token.
    return { ok: false, description: "No se pudo contactar a Telegram (sin conexión o tiempo agotado).", transitorio: true };
  }
}

/** Traduce los errores más comunes de Telegram a un mensaje útil. */
export function explicarError(descripcion: string | undefined): string {
  const d = (descripcion ?? "").toLowerCase();
  if (d.includes("chat not found")) return "Chat ID incorrecto, o aún no enviaste /start al bot.";
  if (d.includes("unauthorized") || d.trim() === "not found") return "Token no válido: Telegram no reconoce este bot.";
  if (d.includes("blocked")) return "El bot fue bloqueado por ese chat.";
  if (d.includes("conflict")) return "El bot tiene un webhook activo; no se pueden leer sus mensajes.";
  return descripcion ?? "Error desconocido de Telegram.";
}

/** Un reintento ante fallos transitorios (red, 5xx) o límite 429; los errores permanentes (token, chat) no se reintentan. */
async function enviarConReintento(b: BotDestino, texto: string, f: Fetch) {
  const intento = () => llamarTelegram(b.token, "sendMessage", { chat_id: b.chatId, text: texto }, f);
  const r = await intento();
  if (r.ok || (!r.transitorio && !r.retryAfter)) return r;
  await new Promise((ok) => setTimeout(ok, (r.retryAfter ?? 1) * 1000));
  return intento();
}

/**
 * Envía el MISMO mensaje a todos los bots indicados, en paralelo e independientemente:
 * que un bot falle (o esté caído) nunca impide que el otro lo reciba.
 */
export async function enviarATodos(bots: BotDestino[], texto: string, f: Fetch = fetch): Promise<ResultadoEnvio[]> {
  const cuerpo = texto.slice(0, 4000);
  const respuestas = await Promise.allSettled(
    bots.map((b) => enviarConReintento(b, cuerpo, f)),
  );
  return respuestas.map((r, i) => {
    const b = bots[i];
    if (r.status === "fulfilled" && r.value.ok) return { slot: b.slot, nombre: b.nombre, ok: true };
    const desc = r.status === "fulfilled" ? r.value.description : "Fallo inesperado al enviar.";
    return { slot: b.slot, nombre: b.nombre, ok: false, error: explicarError(desc) };
  });
}
