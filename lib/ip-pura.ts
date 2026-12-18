// Extracción de la IP del cliente. Módulo puro (sin dependencias de Next) para usarlo en el proxy y en los servicios.
//
// La cabecera X-Forwarded-For la puede escribir el propio cliente; solo es confiable lo que AÑADEN nuestros proxies.
// TRUSTED_PROXY_HOPS = cuántos proxies confiables hay delante de la app (Vercel/Cloudflare/nginx simple = 1).
// Con 0 no se confía en ninguna cabecera (IP desconocida → se limita solo por cuenta, nunca en un cubo compartido).
const IP = /^[0-9a-fA-F:.]{3,45}$/;

export function saltosConfiables(): number {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? "1");
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 1;
}

export function extraerIp(xForwardedFor: string | null, xRealIp: string | null, saltos = saltosConfiables()): string | null {
  if (saltos > 0 && xForwardedFor) {
    const partes = xForwardedFor.split(",").map((s) => s.trim()).filter(Boolean);
    // El cliente real es el elemento añadido por el primer proxy confiable: contando desde la derecha
    const candidata = partes[Math.max(0, partes.length - saltos)];
    if (candidata && IP.test(candidata)) return candidata;
  }
  if (saltos > 0 && xRealIp && IP.test(xRealIp.trim())) return xRealIp.trim();
  return null;
}
