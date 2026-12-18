"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { Medio, SerieDia, SerieMes } from "./Charts";

// Recharts pesa ~130 KB comprimidos y analizarlo bloquea el hilo principal (sobre todo en celulares). Se descarga y se
// ejecuta solo cuando las gráficas entran realmente en pantalla (al desplazarse en celulares); el dashboard (tarjetas y tablas) se ve y responde antes.
// El esqueleto reserva la altura de las tarjetas para que no haya saltos de diseño (CLS).
const Graficos = dynamic(() => import("./Charts").then((m) => m.DashboardCharts), { ssr: false });

function Esqueleto() {
  return (
    <div className="grid gap-6 lg:grid-cols-2" role="status" aria-busy="true">
      <span className="sr-only">Cargando gráficos…</span>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="card min-h-[350px] animate-pulse bg-surface-2" />
      ))}
    </div>
  );
}

export function DashboardCharts(props: { dias: SerieDia[]; meses: SerieMes[]; medios: Medio[] }) {
  const ancla = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ancla.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setVisible(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return <div ref={ancla}>{visible ? <Graficos {...props} /> : <Esqueleto />}</div>;
}
