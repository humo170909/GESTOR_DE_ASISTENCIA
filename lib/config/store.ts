// Configuración del servidor. Prioridad: variables de entorno > data/config.json (creado desde /instalacion).
// Sin "server-only" porque lo usa también proxy.ts (Node runtime). Nunca importar desde componentes cliente.
import fs from "node:fs";
import path from "node:path";

export type ConfigLocal = {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  APP_URL?: string;
};

const ARCHIVO = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "config.json");
let memo: { mtime: number; v: ConfigLocal } | null = null;

export function leerLocal(): ConfigLocal {
  try {
    const st = fs.statSync(ARCHIVO);
    if (memo && memo.mtime === st.mtimeMs) return memo.v;
    const v = JSON.parse(fs.readFileSync(ARCHIVO, "utf8")) as ConfigLocal;
    memo = { mtime: st.mtimeMs, v };
    return v;
  } catch {
    memo = null;
    return {};
  }
}

export function valor(nombre: keyof ConfigLocal): string | undefined {
  return process.env[nombre] || leerLocal()[nombre] || undefined;
}

/** Guarda (fusionando) en data/config.json con permisos restringidos. */
export function guardarLocal(parcial: ConfigLocal): void {
  const nuevo = { ...leerLocal(), ...parcial };
  fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
  const tmp = `${ARCHIVO}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(nuevo, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, ARCHIVO);
  memo = null;
}
