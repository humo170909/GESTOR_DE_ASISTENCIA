import "server-only";
import { randomUUID } from "node:crypto";
import { AppError } from "@/lib/auth/dal";
import { limitar, textoEspera } from "@/lib/limites";
import { admin } from "@/lib/supabase/admin";

const TIPOS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };
const MAX = 5 * 1024 * 1024;
const listos = new Set<string>();

/** El tipo MIME lo declara el cliente (falsificable): se comprueban los primeros bytes reales del archivo. */
export function firmaValida(tipo: string, b: Uint8Array): boolean {
  const ascii = (a: number, n: number) => String.fromCharCode(...b.subarray(a, a + n));
  switch (tipo) {
    case "image/png": return b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x);
    case "image/jpeg": return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/webp": return b.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "application/pdf": return b.length > 5 && ascii(0, 5) === "%PDF-";
    default: return false;
  }
}

async function asegurarBucket(bucket: string) {
  if (listos.has(bucket)) return;
  const { error } = await admin().storage.createBucket(bucket, { public: false, fileSizeLimit: MAX, allowedMimeTypes: Object.keys(TIPOS) });
  if (error && !/already exists|duplicate/i.test(error.message)) {
    console.error("[storage]", error.message);
    throw new AppError("No se pudo preparar el almacenamiento de archivos.");
  }
  listos.add(bucket);
}

/** Sube un adjunto (imagen o PDF ≤ 5 MB) a un bucket privado. Devuelve la ruta, o null si no hay archivo. */
export async function subirAdjunto(bucket: string, carpeta: string, valor: FormDataEntryValue | null, usuarioId?: string): Promise<string | null> {
  if (!(valor instanceof File) || valor.size === 0) return null;
  const ext = TIPOS[valor.type];
  if (!ext) throw new AppError("El documento debe ser una imagen (PNG, JPG, WEBP) o un PDF.");
  if (valor.size > MAX) throw new AppError("El documento no puede superar 5 MB.");
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(carpeta)) throw new AppError("Carpeta de destino no válida.");
  if (usuarioId) {
    // 20 subidas cada 10 minutos por usuario: evita llenar el almacenamiento o consumir CPU con archivos
    const l = await limitar(`up:${usuarioId}`, 20, 600);
    if (!l.permitido) throw new AppError(`Demasiadas subidas seguidas. Espera ${textoEspera(l.reintentarSeg)}.`);
  }
  const contenido = Buffer.from(await valor.arrayBuffer());
  if (!firmaValida(valor.type, contenido)) throw new AppError("El archivo no corresponde a una imagen o PDF válido.");
  await asegurarBucket(bucket);
  const ruta = `${carpeta}/${randomUUID()}.${ext}`;
  const { error } = await admin().storage.from(bucket).upload(ruta, contenido, { contentType: valor.type });
  if (error) throw new AppError("No se pudo subir el documento.");
  return ruta;
}

export async function quitarAdjunto(bucket: string, ruta: string | null) {
  if (ruta) await admin().storage.from(bucket).remove([ruta]);
}

/** URLs firmadas (1 h) para mostrar adjuntos privados. */
export async function urlsFirmadas(bucket: string, rutas: (string | null)[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const limpias = rutas.filter((r): r is string => !!r);
  if (!limpias.length) return out;
  const { data } = await admin().storage.from(bucket).createSignedUrls(limpias, 3600);
  data?.forEach((f) => f.path && f.signedUrl && out.set(f.path, f.signedUrl));
  return out;
}
