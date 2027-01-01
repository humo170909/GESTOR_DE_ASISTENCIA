import type { Rol } from "@/types";

export type Modulo =
  | "dashboard"
  | "registro"
  | "colaboradores"
  | "horarios"
  | "asistencia"
  | "gestion_asistencia"
  | "asistencia_general"
  | "modificar_asistencia"
  | "tardanzas"
  | "permisos"
  | "reportes"
  | "usuarios"
  | "auditoria"
  | "configuracion";

// Matriz de permisos única: la usan el menú (UI) y la validación del servidor.
// La supervisora gestiona operación de personal (horarios, tardanzas, permisos) y el registro diario;
// no accede a usuarios, configuración, auditoría, reportes ni al dashboard financiero.
// Las reglas finas (propiedad, cierres, motivos obligatorios) se aplican además en la base de datos.
export const ACCESO: Record<Modulo, Rol[]> = {
  dashboard: ["administrador"],
  registro: ["administrador", "supervisor"],
  colaboradores: ["administrador"],
  horarios: ["administrador", "supervisor", "colaborador"], // el colaborador solo consulta el suyo
  asistencia: ["administrador", "supervisor", "colaborador"], // supervisor/colaborador: marcación propia
  gestion_asistencia: ["administrador"], // tablero de todos, registro manual, ausencias
  asistencia_general: ["administrador", "supervisor"], // clasificación semanal de todo el personal
  modificar_asistencia: ["administrador", "supervisor"], // con motivo y auditoría; límites de la supervisora en la base
  tardanzas: ["administrador", "supervisor"],
  permisos: ["administrador", "supervisor"],
  reportes: ["administrador"],
  usuarios: ["administrador"],
  auditoria: ["administrador"],
  configuracion: ["administrador"],
};

export function puede(rol: Rol, modulo: Modulo): boolean {
  return ACCESO[modulo].includes(rol);
}

export function inicioPara(rol: Rol): string {
  if (rol === "administrador") return "/dashboard";
  if (rol === "supervisor") return "/registro-diario";
  return "/asistencia";
}
