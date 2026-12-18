import { Suspense } from "react";
import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { ActionForm } from "@/components/ui/ActionForm";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Campo } from "@/components/ui";
import { crearPrimerAdminAction, guardarConexionAction } from "@/features/instalacion/actions";
import { contarPerfiles } from "@/lib/instalacion";
import { supabaseConfigurado } from "@/lib/supabase/admin";

export const metadata = { title: "Instalación — KRD IMPORTACIONES S.A.C." };

function leerSchema(): string {
  try {
    return fs.readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), "database", "schema.sql"), "utf8");
  } catch {
    return "";
  }
}

async function Asistente() {
  await connection(); // el estado de instalación se evalúa en cada visita

  if (!supabaseConfigurado()) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    return (
      <>
        <p className="text-[12px] font-semibold uppercase tracking-widest text-primary">Paso 1 de 2</p>
        <h1 className="mb-1 mt-1 text-3xl font-bold">Conectar la base de datos</h1>
        <p className="mb-6 text-muted">Supabase → Project Settings → API. Estos datos se guardan solo en el servidor.</p>
        <ActionForm action={guardarConexionAction} submitLabel="Verificar y guardar" reset={false}>
          <Campo etiqueta="Project URL"><input name="url" required className="input" placeholder="https://xxxx.supabase.co" /></Campo>
          <Campo etiqueta="Clave anónima (anon / publishable)"><PasswordInput name="anon" autoComplete="off" /></Campo>
          <Campo etiqueta="Clave de servicio (service_role / secret)" ayuda="Nunca se muestra en pantalla ni llega al navegador.">
            <PasswordInput name="service" autoComplete="off" />
          </Campo>
          <Campo etiqueta="URL pública de esta aplicación" ayuda="Se usa en los enlaces de recuperación de contraseña.">
            <input name="app_url" required className="input" defaultValue={`${proto}://${host}`} />
          </Campo>
        </ActionForm>
      </>
    );
  }

  const { count, error } = await contarPerfiles();
  if (error) {
    return (
      <>
        <p className="text-[12px] font-semibold uppercase tracking-widest text-primary">Paso 1 de 2 · casi listo</p>
        <h1 className="mb-1 mt-1 text-2xl font-bold">Crear las tablas</h1>
        <p className="mb-3 text-muted">
          La conexión funciona, pero la base está vacía. Copia este SQL, pégalo en <b>Supabase → SQL Editor</b>, ejecútalo y recarga esta página.
        </p>
        <textarea readOnly rows={14} className="input font-mono" style={{ fontSize: 11 }} defaultValue={leerSchema()} />
      </>
    );
  }
  if ((count ?? 0) > 0) redirect("/login");

  return (
    <>
      <p className="text-[12px] font-semibold uppercase tracking-widest text-primary">Paso 2 de 2</p>
      <h1 className="mb-1 mt-1 text-3xl font-bold">Crear el administrador</h1>
      <p className="mb-6 text-muted">Esta cuenta tendrá acceso total. Solo se puede crear mientras no exista ningún usuario.</p>
      <ActionForm action={crearPrimerAdminAction} submitLabel="Crear administrador" reset={false}>
        <Campo etiqueta="Nombre completo"><input name="nombre" required className="input" maxLength={100} /></Campo>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Usuario"><input name="usuario" required className="input" pattern="[a-z0-9._-]{3,30}" placeholder="admin" /></Campo>
          <Campo etiqueta="Correo"><input name="email" type="email" required className="input" /></Campo>
        </div>
        <Campo etiqueta="Contraseña" ayuda="Mínimo 8 caracteres, con letras y números."><PasswordInput name="clave" autoComplete="new-password" /></Campo>
      </ActionForm>
    </>
  );
}

export default function InstalacionPage() {
  return (
    <AuthLayout>
      <Suspense fallback={<p className="text-muted">Comprobando el estado…</p>}>
        <Asistente />
      </Suspense>
    </AuthLayout>
  );
}
