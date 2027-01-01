import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { EtiquetasTablas } from "@/components/layout/EtiquetasTablas";

export function PageHeader({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion?: string;
  children?: React.ReactNode;
}) {
  return (
    <>
    {/* Se hidrata junto con el contenido de la página: etiqueta las tablas solo cuando React ya las controla */}
    <EtiquetasTablas />
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{titulo}</h2>
        {descripcion && <p className="mt-0.5 text-muted">{descripcion}</p>}
      </div>
      {children && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto [&_form]:w-full [&_form]:sm:w-auto">{children}</div>}
    </div>
    </>
  );
}

export function StatCard({
  titulo,
  valor,
  detalle,
  icono: Icono,
  tono = "primary",
}: {
  titulo: string;
  valor: string;
  detalle?: string;
  icono: LucideIcon;
  tono?: "primary" | "ok" | "warn" | "bad" | "accent";
}) {
  const colores = {
    primary: "bg-primary-soft text-primary",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn",
    bad: "bg-bad-soft text-bad",
    accent: "bg-accent-soft text-accent",
  }[tono];
  return (
    <div className="card flex flex-col gap-2 p-3.5 sm:gap-3 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-muted" style={{ fontFamily: "var(--font-sans)" }}>{titulo}</h3>
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${colores}`}>
          <Icono size={16} />
        </span>
      </div>
      <p className="font-display text-xl font-bold tabular-nums sm:text-2xl">{valor}</p>
      {detalle && <p className="text-[12px] text-muted">{detalle}</p>}
    </div>
  );
}

export function Vacio({ texto }: { texto: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-muted">
      <Inbox size={28} />
      <p>{texto}</p>
    </div>
  );
}

export function Seccion({
  titulo,
  descripcion,
  acciones,
  children,
  sinPadding = false,
}: {
  titulo: string;
  descripcion?: string;
  acciones?: React.ReactNode;
  children: React.ReactNode;
  sinPadding?: boolean;
}) {
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h3 className="text-base font-bold">{titulo}</h3>
          {descripcion && <p className="text-[12px] text-muted">{descripcion}</p>}
        </div>
        {acciones}
      </header>
      <div className={sinPadding ? "relative overflow-x-auto" : "px-5 pb-5"}>{children}</div>
    </section>
  );
}

export function Campo({
  etiqueta,
  children,
  ayuda,
}: {
  etiqueta: string;
  children: React.ReactNode;
  ayuda?: string;
}) {
  return (
    <label className="block">
      <span className="label">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1 block text-[11px] text-muted">{ayuda}</span>}
    </label>
  );
}

export function Insignia({ tono, children }: { tono?: "ok" | "warn" | "bad" | "info" | "primary"; children: React.ReactNode }) {
  return <span className={`badge ${tono ? `badge-${tono}` : ""}`}>{children}</span>;
}

export function Progreso({ valor, tono = "primary" }: { valor: number; tono?: "primary" | "ok" | "warn" }) {
  const pct = Math.max(0, Math.min(100, valor));
  const color = { primary: "var(--primary)", ok: "var(--ok)", warn: "var(--warn)" }[tono];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

/** Paginación por enlaces (sin JavaScript en el cliente). `href(p)` arma la URL de la página p. */
export function Paginador({ pagina, total, porPagina, href }: { pagina: number; total: number; porPagina: number; href: (p: number) => string }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (paginas <= 1) return null;
  return (
    <nav aria-label="Paginación" className="flex items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px]">
      <span className="text-muted">Página {pagina} de {paginas} · {total} registros</span>
      <span className="flex gap-2">
        {pagina > 1 && <Link className="btn btn-sm" href={href(pagina - 1)} rel="prev">← Anterior</Link>}
        {pagina < paginas && <Link className="btn btn-sm" href={href(pagina + 1)} rel="next">Siguiente →</Link>}
      </span>
    </nav>
  );
}
