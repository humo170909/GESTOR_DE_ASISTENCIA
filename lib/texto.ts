// Texto y búsqueda (puro: lo usan el navegador y el servidor, así pantalla y exportaciones filtran igual).
export const normalizar = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Todas las palabras buscadas aparecen en el texto, en cualquier orden, sin distinguir mayúsculas ni tildes. */
export function coincide(texto: string, consulta: string): boolean {
  const t = normalizar(texto);
  return normalizar(consulta).split(/\s+/).filter(Boolean).every((p) => t.includes(p));
}

export const nombreCompleto = (c: { nombres: string; apellidos: string }) => `${c.apellidos}, ${c.nombres}`;
