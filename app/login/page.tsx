import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { User } from "lucide-react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { ActionForm } from "@/components/ui/ActionForm";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Campo } from "@/components/ui";
import { loginAction } from "@/features/auth/actions";
import { getUser } from "@/lib/auth/dal";
import { inicioPara } from "@/lib/auth/permissions";
import { supabaseConfigurado } from "@/lib/supabase/admin";

export const metadata = { title: "Iniciar sesión — KRD IMPORTACIONES S.A.C." };

async function RedirigirSiHaySesion() {
  const user = await getUser();
  if (user) redirect(inicioPara(user.rol));
  return null;
}

async function AvisoConfiguracion() {
  await connection();
  if (supabaseConfigurado()) return null;
  return (
    <p role="alert" className="mb-4 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">
      El sistema aún no tiene conexión a la base de datos. <Link href="/instalacion" className="font-semibold underline">Abrir el asistente de instalación</Link>.
    </p>
  );
}

export default function LoginPage() {
  return (
    <AuthLayout>
      <Suspense fallback={null}>
        <RedirigirSiHaySesion />
      </Suspense>
      <p className="text-[12px] font-semibold uppercase tracking-widest text-primary">Acceso al sistema</p>
      <h1 className="mb-1 mt-1 text-3xl font-bold">Iniciar sesión</h1>
      <p className="mb-6 text-muted">Ingresa con tu usuario corporativo.</p>
      <Suspense fallback={null}>
        <AvisoConfiguracion />
      </Suspense>
      <ActionForm action={loginAction} submitLabel="Iniciar sesión" reset={false}>
        <Campo etiqueta="Correo electrónico o usuario">
          <div className="relative">
            <User size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              name="identificador"
              required
              minLength={3}
              maxLength={120}
              autoComplete="username"
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="usuario o correo@empresa.com"
            />
          </div>
        </Campo>
        <Campo etiqueta="Contraseña">
          <PasswordInput />
        </Campo>
      </ActionForm>
      <p className="mt-4 text-center">
        <Link href="/recuperar" className="text-[13px] font-semibold text-primary hover:underline">
          ¿Olvidaste tu contraseña?
        </Link>
      </p>
    </AuthLayout>
  );
}
