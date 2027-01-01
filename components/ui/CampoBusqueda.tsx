"use client";

import { Search, X } from "lucide-react";

/** Buscador con botón para limpiar (lo comparten Asistencia, Control de tardanzas y Reportes). */
export function CampoBusqueda({
  id, valor, alCambiar, etiqueta = "Buscar colaborador", placeholder = "Escribe el nombre o apellido del colaborador",
}: {
  id: string;
  valor: string;
  alCambiar: (v: string) => void;
  etiqueta?: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-base font-bold">{etiqueta}</label>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
        <input
          id={id}
          type="search"
          value={valor}
          maxLength={80}
          onChange={(e) => alCambiar(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          className="input border-2 [&::-webkit-search-cancel-button]:hidden"
          style={{ paddingLeft: 38, paddingRight: 40 }}
        />
        {valor && (
          <button type="button" onClick={() => alCambiar("")} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-surface-2">
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
