// RESPALDO de datos (SOLO LECTURA). Exporta todas las tablas del esquema public a JSON.
//   node --env-file=.env.local scripts/respaldo-db.mjs
// Los archivos se guardan en ./respaldo/db_<fecha>/ (excluido de git). Contienen datos del negocio: guárdalos cifrados y fuera del servidor.
// Los tokens de Telegram salen CIFRADOS (tal como están en la base); sin TELEGRAM_ENCRYPTION_KEY no son utilizables.
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}
const sb = createClient(url, key, { auth: { persistSession: false } });
const spec = await fetch(`${url}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } }).then((r) => r.json());
const tablas = Object.keys(spec.definitions ?? {}).sort();

const dir = `respaldo/db_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
fs.mkdirSync(dir, { recursive: true });
let total = 0;
for (const t of tablas) {
  const filas = [];
  for (let i = 0; i < 200; i++) {
    const { data, error } = await sb.from(t).select("*").range(i * 1000, i * 1000 + 999);
    if (error) { console.error(`✗ ${t}: ${error.message}`); break; }
    filas.push(...data);
    if (data.length < 1000) break;
  }
  fs.writeFileSync(`${dir}/${t}.json`, JSON.stringify(filas));
  total += filas.length;
  console.log(`${t.padEnd(28)} ${filas.length} filas`);
}
// Cuentas de acceso (Auth): solo id/correo/fechas, nunca contraseñas
const { data: usuarios } = await sb.auth.admin.listUsers({ perPage: 1000 });
fs.writeFileSync(`${dir}/auth_users.json`, JSON.stringify((usuarios?.users ?? []).map((u) => ({ id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at }))));
console.log(`\nRespaldo completo en ${dir} (${total} filas, ${tablas.length} tablas + cuentas Auth).`);
console.log("Restauración: volver a insertar las filas de cada JSON con el esquema de database/schema.sql (las contraseñas se restablecen desde Auth).");
