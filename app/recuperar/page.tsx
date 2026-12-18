import Link from "next/link";
import { Mail } from "lucide-react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { ActionForm } from "@/components/ui/ActionForm";
import { Campo } from "@/components/ui";
import { recuperarAction } from "@/features/auth/actions";

export const metadata = { title: "Recuperar contraseña — KRD IMPORTACIONES S.A.C." };

export default function RecuperarPage() {
  return (
    <AuthLayout>
      <h1 className="mb-1 text-3xl font-bold">Recuperar contraseña</h1>
      <p className="mb-6 text-muted">Te enviaremos un enlace a tu correo corporativo.</p>
      <ActionForm action={recuperarAction} submitLabel="Enviar enlace de recuperación">
        <Campo etiqueta="Correo electrónico">
          <div className="relative">
            <Mail size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input name="email" type="email" required maxLength={120} autoComplete="email" className="input" style={{ paddingLeft: 36 }} />
          </div>
        </Campo>
      </ActionForm>
      <p className="mt-4 text-center">
        <Link href="/login" className="text-[13px] font-semibold text-primary hover:underline">Volver a iniciar sesión</Link>
      </p>
    </AuthLayout>
  );
}
