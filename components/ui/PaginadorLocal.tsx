"use client";

/** Paginación de una lista que ya está en el navegador. */
export function PaginadorLocal({ pagina, paginas, ir }: { pagina: number; paginas: number; ir: (p: number) => void }) {
  if (paginas <= 1) return null;
  return (
    <nav aria-label="Paginación" className="flex items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px]">
      <span className="text-muted">Página {pagina} de {paginas}</span>
      <span className="flex gap-2">
        <button type="button" className="btn btn-sm" disabled={pagina === 1} onClick={() => ir(pagina - 1)}>← Anterior</button>
        <button type="button" className="btn btn-sm" disabled={pagina === paginas} onClick={() => ir(pagina + 1)}>Siguiente →</button>
      </span>
    </nav>
  );
}
