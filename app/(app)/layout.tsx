import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AppShell, type NavItem } from "@/components/layout/AppShell";
import { logoutAction } from "@/features/auth/actions";
import { getUser } from "@/lib/auth/dal";
import { puede, type Modulo } from "@/lib/auth/permissions";
import { ROL_LABEL } from "@/types";

const MENU: { modulo: Modulo; href: string; label: string }[] = [
  { modulo: "dashboard", href: "/dashboard", label: "Dashboard" },
  { modulo: "registro", href: "/registro-diario", label: "Registro diario" },
  { modulo: "colaboradores", href: "/colaboradores", label: "Colaboradores" },
  { modulo: "horarios", href: "/horarios", label: "Horarios" },
  { modulo: "asistencia", href: "/asistencia", label: "Asistencia" },
  { modulo: "tardanzas", href: "/tardanzas", label: "Control de tardanzas" },
  { modulo: "permisos", href: "/permisos", label: "Permisos" },
  { modulo: "reportes", href: "/reportes", label: "Reportes" },
  { modulo: "usuarios", href: "/usuarios", label: "Usuarios y permisos" },
  { modulo: "auditoria", href: "/auditoria", label: "Auditoría" },
  { modulo: "configuracion", href: "/configuracion", label: "Configuración" },
];

async function Shell({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");
  const items: NavItem[] = MENU.filter((m) => puede(user.rol, m.modulo)).map((m) => ({
    href: m.href,
    label: m.label,
    icono: m.modulo,
  }));
  return (
    <AppShell items={items} nombre={user.nombre} rolLabel={ROL_LABEL[user.rol]} logout={logoutAction}>
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={<div className="flex min-h-screen items-center justify-center text-muted">Cargando…</div>}
    >
      <Shell>{children}</Shell>
    </Suspense>
  );
}
