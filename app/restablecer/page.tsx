import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { ActionForm } from "@/components/ui/ActionForm";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Campo } from "@/components/ui";
import { restablecerAction } from "@/features/auth/actions";
import { getUser } from "@/lib/auth/dal";

export const metadata = { title: "Nueva contraseña — KRD IMPORTACIONES S.A.C." };

async function Formulario() {
  const user = await getUser();
  if (!user) redirect("/recuperar");
  return (
    <ActionForm action={restablecerAction} submitLabel="Guardar nueva contraseña" reset={false}>
      <Campo etiqueta="Nueva contraseña" ayuda="Mínimo 8 caracteres, con letras y números.">
        <PasswordInput name="clave" autoComplete="new-password" />
      </Campo>
      <Campo etiqueta="Confirmar contraseña">
        <PasswordInput name="confirmar" autoComplete="new-password" />
      </Campo>
    </ActionForm>
  );
}

export default function RestablecerPage() {
  return (
    <AuthLayout>
      <h1 className="mb-1 text-3xl font-bold">Nueva contraseña</h1>
      <p className="mb-6 text-muted">Define una contraseña segura para tu cuenta.</p>
      <Suspense fallback={null}>
        <Formulario />
      </Suspense>
    </AuthLayout>
  );
}
