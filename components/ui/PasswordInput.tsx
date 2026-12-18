"use client";

import { useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";

export function PasswordInput({ name = "clave", autoComplete = "current-password", required = true }: { name?: string; autoComplete?: string; required?: boolean }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="relative">
      <Lock size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        name={name}
        type={ver ? "text" : "password"}
        required={required}
        minLength={required ? 6 : undefined}
        maxLength={600}
        autoComplete={autoComplete}
        className="input"
        style={{ paddingLeft: 36, paddingRight: 40 }}
      />
      <button
        type="button"
        onClick={() => setVer((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-fg"
        aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"}
      >
        {ver ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}
