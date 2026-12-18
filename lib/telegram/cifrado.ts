// Cifrado de los tokens de Telegram (AES-256-GCM). Módulo puro y sin dependencias de la app.
// La clave es independiente (variable de entorno TELEGRAM_ENCRYPTION_KEY) y SOLO se usa en el servidor.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const VERSION = "v1";

/** 64 caracteres hex => 32 bytes; cualquier otro texto (≥ 32 caracteres) se deriva con SHA-256. */
export function derivarClave(valor: string | undefined): Buffer {
  if (!valor || valor.length < 32) throw new Error("La clave de cifrado de Telegram no está configurada o es demasiado corta.");
  return /^[0-9a-f]{64}$/i.test(valor) ? Buffer.from(valor, "hex") : createHash("sha256").update(valor).digest();
}

/** → "v1.iv.etiqueta.cifrado" (base64). Cada cifrado usa un IV aleatorio distinto. */
export function cifrarToken(texto: string, clave: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", clave, iv);
  const ct = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return [VERSION, iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(".");
}

/** null si el valor está alterado o la clave no corresponde (GCM autentica el contenido). */
export function descifrarToken(valor: string, clave: Buffer): string | null {
  try {
    const [v, iv, tag, ct] = valor.split(".");
    if (v !== VERSION) return null;
    const d = createDecipheriv("aes-256-gcm", clave, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** "123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxx" → "1234••••••••xxxx" (nunca el token completo). */
export function enmascarar(token: string): string {
  if (token.length <= 8) return "••••••••";
  return `${token.slice(0, 4)}••••••••${token.slice(-4)}`;
}
