"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlarmClock,
  CalendarClock,
  ClipboardList,
  FileCheck2,
  BarChart3,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Shield,
  Users,
  UserCog,
  X,
  type LucideIcon,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { Avisos } from "@/components/ui/Avisos";

const ICONOS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  registro: ClipboardList,
  colaboradores: Users,
  horarios: CalendarClock,
  permisos: FileCheck2,
  asistencia: Clock,
  tardanzas: AlarmClock,
  reportes: BarChart3,
  usuarios: UserCog,
  auditoria: Shield,
  configuracion: Settings,
};

export type NavItem = { href: string; label: string; icono: string };

export function AppShell({
  items,
  nombre,
  rolLabel,
  logout,
  children,
}: {
  items: NavItem[];
  nombre: string;
  rolLabel: string;
  logout: () => Promise<void>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [abierto, setAbierto] = useState(false);
  // Menú móvil: Esc lo cierra y el fondo no se desplaza mientras está abierto
  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("keydown", alTeclear);
    const previo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = previo;
    };
  }, [abierto]);
  const actual = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));

  const menu = (
    <div className="flex h-full flex-col justify-between" style={{ background: "var(--nav-bg)", color: "var(--nav-fg)" }}>
      <div>
        <div className="flex items-center gap-3 px-5 py-5" style={{ borderBottom: "1px solid var(--nav-line)" }}>
          <Image src="/logo-mark.png" alt="KRD" width={44} height={44} className="rounded-lg" priority />
          <div className="leading-tight">
            <p className="font-display text-[15px] font-bold text-white">KRD IMPORTACIONES</p>
            <p className="text-[11px]" style={{ color: "var(--nav-fg-dim)" }}>S.A.C. · Gestión Integral</p>
          </div>
        </div>
        <nav aria-label="Menú principal" className="flex flex-col gap-0.5 p-2">
          {items.map((it) => {
            const Icon = ICONOS[it.icono] ?? LayoutDashboard;
            const activo = actual?.href === it.href;
            return (
              <Link
                key={it.href}
                href={it.href}
                onClick={() => setAbierto(false)}
                aria-current={activo ? "page" : undefined}
                className="flex items-center gap-3 rounded-lg px-3 py-3 text-[13px] font-semibold transition-colors lg:py-2.5"
                style={{
                  background: activo ? "var(--nav-active)" : "transparent",
                  color: activo ? "#fff" : "var(--nav-fg)",
                  boxShadow: activo ? "inset 3px 0 0 #9575ff" : undefined,
                }}
              >
                <Icon size={16} className="shrink-0" />
                {it.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="p-3" style={{ borderTop: "1px solid var(--nav-line)" }}>
        <div className="mb-2 px-2">
          <p className="truncate text-[13px] font-semibold text-white">{nombre}</p>
          <p className="text-[11px] uppercase tracking-wide" style={{ color: "#3db4ff" }}>{rolLabel}</p>
        </div>
        <form action={logout}>
          <button
            type="submit"
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold hover:bg-white/5"
            style={{ color: "var(--nav-fg)" }}
          >
            <LogOut size={16} /> Cerrar sesión
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 lg:block">{menu}</aside>

      {abierto && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/60" onClick={() => setAbierto(false)} />
          <div className="absolute inset-y-0 left-0 w-[min(16rem,85vw)] overflow-y-auto">{menu}</div>
          <button
            type="button"
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-2 text-white"
            onClick={() => setAbierto(false)}
            aria-label="Cerrar menú"
          >
            <X size={18} />
          </button>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 lg:px-6"
          style={{ background: "var(--surface)", borderBottom: "1px solid var(--line)" }}
        >
          <div className="flex items-center gap-3">
            <button type="button" className="btn lg:hidden" style={{ width: 36, padding: 0 }} onClick={() => setAbierto(true)} aria-label="Abrir menú">
              <Menu size={18} />
            </button>
            <h1 className="text-lg font-bold">{actual?.label ?? "KRD"}</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-[13px] text-muted sm:inline">{nombre}</span>
            <ThemeToggle />
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 lg:p-6">{children}</main>
      </div>
      <Avisos />
    </div>
  );
}
