"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

const EVENTO = "krd:aviso";

/** Notificación de éxito visible aunque la ventana que originó la acción ya se haya cerrado. */
export function notificar(mensaje: string) {
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: mensaje }));
}

export function Avisos() {
  const [mensaje, setMensaje] = useState("");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const alAvisar = (e: Event) => {
      setMensaje((e as CustomEvent<string>).detail);
      clearTimeout(t);
      t = setTimeout(() => setMensaje(""), 5000);
    };
    window.addEventListener(EVENTO, alAvisar);
    return () => {
      window.removeEventListener(EVENTO, alAvisar);
      clearTimeout(t);
    };
  }, []);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      {mensaje && (
        <p className="flex max-w-md items-start gap-2 rounded-lg border border-ok bg-surface px-4 py-3 text-[13px] font-semibold text-ok shadow-lg">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {mensaje}
        </p>
      )}
    </div>
  );
}
