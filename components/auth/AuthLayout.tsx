import Image from "next/image";
import { Eye, ShieldCheck, UserCheck } from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

const ROLES = [
  { icono: ShieldCheck, nombre: "ADMINISTRADOR", texto: "Acceso total: ingresos, gastos, cierres, personal, reportes y seguridad." },
  { icono: Eye, nombre: "SUPERVISOR", texto: "Registro diario de ingresos por medio de pago, gastos y cierre del día." },
  { icono: UserCheck, nombre: "COLABORADOR", texto: "Marcación de entrada y salida en la plataforma." },
];

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside
        className="relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:flex"
        style={{ background: "linear-gradient(160deg, #04060e 0%, #0b0f2c 55%, #121047 100%)" }}
      >
        <div
          aria-hidden
          className="absolute -right-24 -top-24 h-96 w-96 rounded-full opacity-40 blur-3xl"
          style={{ background: "radial-gradient(circle, #7b5ef8, transparent 70%)" }}
        />
        <div
          aria-hidden
          className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full opacity-30 blur-3xl"
          style={{ background: "radial-gradient(circle, #3db4ff, transparent 70%)" }}
        />
        <div className="relative">
          <Image src="/logo-krd.png" alt="KRD Importaciones" width={260} height={272} priority className="rounded-2xl" />
        </div>
        <div className="relative max-w-md">
          <h2 className="font-display text-2xl font-bold">KRD IMPORTACIONES S.A.C.</h2>
          <p className="mt-1 text-[#9fb0d9]">Sistema de Gestión Empresarial</p>
          <p className="mt-8 text-[11px] font-semibold uppercase tracking-widest text-[#6f7ca3]">Control de acceso basado en roles</p>
          <ul className="mt-3 grid gap-3">
            {ROLES.map(({ icono: I, nombre, texto }) => (
              <li key={nombre} className="flex gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
                <I size={18} className="mt-0.5 shrink-0 text-[#3db4ff]" />
                <div>
                  <p className="text-[12px] font-bold tracking-wide">{nombre}</p>
                  <p className="text-[12px] text-[#9fb0d9]">{texto}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="relative flex items-center justify-center p-6">
        <div className="absolute right-4 top-4"><ThemeToggle /></div>
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <Image src="/logo-mark.png" alt="KRD" width={48} height={48} className="rounded-lg" />
            <div>
              <p className="font-display text-base font-bold">KRD IMPORTACIONES S.A.C.</p>
              <p className="text-[12px] text-muted">Sistema de Gestión Empresarial</p>
            </div>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
