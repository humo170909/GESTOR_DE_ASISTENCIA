"use client";

import { useActionState, useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { notificar } from "@/components/ui/Avisos";

type Estado = { ok?: boolean; error?: string; message?: string; codigo?: string };

export function ActionForm({
  action,
  children,
  submitLabel = "Guardar",
  className = "grid gap-4",
  reset = true,
  sinBoton = false,
  variante = "btn-primary",
}: {
  action: (prev: Estado, fd: FormData) => Promise<Estado>;
  children: React.ReactNode;
  submitLabel?: string;
  className?: string;
  reset?: boolean;
  sinBoton?: boolean;
  variante?: string;
}) {
  const [estado, formAction, pendiente] = useActionState<Estado, FormData>(action, {});
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (estado.ok) {
      if (reset) ref.current?.reset();
      const ventana = ref.current?.closest("dialog");
      if (ventana && !estado.codigo) {
        // La ventana se cierra: la confirmación se muestra como notificación
        if (estado.message) notificar(estado.message);
        ventana.close();
      }
    }
  }, [estado, reset]);

  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {estado.error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {estado.error}
        </p>
      )}
      {estado.ok && estado.message && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-ok-soft px-3 py-2 text-[13px] text-ok">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {estado.message}
        </p>
      )}
      {estado.codigo && (
        <p className="rounded-lg border border-line bg-surface-2 px-3 py-3 text-center font-mono text-xl tracking-widest select-all">
          {estado.codigo}
        </p>
      )}
      {!sinBoton && (
        <button type="submit" disabled={pendiente} className={`btn ${variante}`}>
          {pendiente && <Loader2 size={16} className="animate-spin" />} {submitLabel}
        </button>
      )}
    </form>
  );
}
