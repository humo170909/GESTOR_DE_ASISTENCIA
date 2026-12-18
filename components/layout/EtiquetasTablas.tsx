"use client";

import { useEffect } from "react";

// Etiqueta cada celda con el texto de su encabezado para mostrar las tablas como tarjetas en celulares (CSS: attr(data-label)).
// Se hace DESPUÉS de hidratar: modificar el DOM antes (p. ej. con un script en línea) provoca errores de hidratación,
// porque React encuentra atributos que no existen en su árbol.
function etiquetar(tabla: Element) {
  const encabezados = Array.from(tabla.querySelectorAll("thead th"), (th) => (th.textContent ?? "").trim());
  if (!encabezados.length) return;
  tabla.querySelectorAll("tbody tr").forEach((fila) => {
    Array.from(fila.children).forEach((celda, i) => {
      if (celda.tagName === "TD" && !celda.hasAttribute("data-label")) celda.setAttribute("data-label", encabezados[i] ?? "");
    });
  });
}

function etiquetarTodas() {
  document.querySelectorAll("table.tbl").forEach(etiquetar);
}

export function EtiquetasTablas() {
  useEffect(() => {
    etiquetarTodas();
    let pendiente = 0;
    // Filas o tablas nuevas (navegación, filtros, streaming): se reetiqueta una vez por cuadro de animación
    const observador = new MutationObserver(() => {
      cancelAnimationFrame(pendiente);
      pendiente = requestAnimationFrame(etiquetarTodas);
    });
    observador.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(pendiente);
      observador.disconnect();
    };
  }, []);
  return null;
}
