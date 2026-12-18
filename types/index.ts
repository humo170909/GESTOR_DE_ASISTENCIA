export type Rol = "administrador" | "supervisor" | "colaborador";

export const ROLES: Rol[] = ["administrador", "supervisor", "colaborador"];

export const ROL_LABEL: Record<Rol, string> = {
  administrador: "Administrador",
  supervisor: "Supervisor",
  colaborador: "Colaborador",
};

export type SessionUser = {
  id: string;
  usuario: string;
  email: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
};

export type MetodoPago = "efectivo" | "yape" | "plin" | "transferencia" | "tarjeta";
export const METODOS_PAGO: MetodoPago[] = ["efectivo", "yape", "plin", "transferencia", "tarjeta"];
export const METODO_LABEL: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  yape: "Yape",
  plin: "Plin",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
};

export const CATEGORIAS_GASTO = [
  "alquiler",
  "servicios",
  "transporte",
  "sueldos",
  "alimentacion",
  "compras",
  "mantenimiento",
  "otros",
] as const;
export type CategoriaGasto = (typeof CATEGORIAS_GASTO)[number];
export const CATEGORIA_LABEL: Record<CategoriaGasto, string> = {
  alquiler: "Alquiler",
  servicios: "Servicios",
  transporte: "Transporte",
  sueldos: "Sueldos",
  alimentacion: "Alimentación",
  compras: "Compras",
  mantenimiento: "Mantenimiento",
  otros: "Otros",
};

export type Colaborador = {
  id: string;
  perfil_id: string | null;
  nombres: string;
  apellidos: string;
  dni: string;
  cargo: string;
  area: string;
  fecha_ingreso: string;
  estado_laboral: "activo" | "suspendido" | "cesado";
};

export type Asistencia = {
  id: string;
  colaborador_id: string;
  fecha: string;
  hora_programada_entrada: string | null;
  hora_programada_salida: string | null;
  entrada: string | null;
  salida: string | null;
  minutos_tardanza: number;
  minutos_salida_anticipada: number;
  estado: "presente" | "tarde" | "falta" | "permiso" | "descanso" | "vacaciones" | "justificado";
  origen: "web" | "manual";
  observacion: string | null;
};


export const MEDIOS_INGRESO = ["yape_tienda", "yape_virtual", "plin", "tarjeta", "efectivo"] as const;
export type MedioIngreso = (typeof MEDIOS_INGRESO)[number];
export const MEDIO_LABEL: Record<MedioIngreso, string> = {
  yape_tienda: "Yape tienda",
  yape_virtual: "Yape virtual",
  plin: "Plin",
  tarjeta: "Tarjeta",
  efectivo: "Efectivo",
};

export type RegistroDiario = {
  id: string;
  fecha: string;
  supervisor_id: string;
  yape_tienda: number;
  yape_virtual: number;
  plin: number;
  tarjeta: number;
  efectivo: number;
  total_ingresos: number;
  observaciones: string | null;
  estado: "abierto" | "cerrado" | "anulado";
  creado_en: string;
  actualizado_en: string;
  cerrado_en: string | null;
  cerrado_por: string | null;
  anulado_motivo: string | null;
};

export type Gasto = {
  id: string;
  registro_id: string | null;
  fecha: string;
  descripcion: string;
  categoria: CategoriaGasto;
  importe: number;
  responsable: string;
  metodo_pago: MetodoPago;
  observaciones: string | null;
  comprobante: string | null;
  comprobante_path: string | null;
  estado: "activo" | "anulado";
  anulado_motivo: string | null;
  creado_en: string;
};

export const TIPOS_PERMISO = ["personal", "salud", "familiar", "administrativo", "otros"] as const;
export type TipoPermiso = (typeof TIPOS_PERMISO)[number];
export const TIPO_PERMISO_LABEL: Record<TipoPermiso, string> = {
  personal: "Personal",
  salud: "Salud",
  familiar: "Familiar",
  administrativo: "Administrativo",
  otros: "Otros",
};

export const MEDIOS_COMUNICACION = ["presencial", "telefono", "whatsapp", "telegram", "correo", "otro"] as const;
export const MEDIO_COMUNICACION_LABEL: Record<(typeof MEDIOS_COMUNICACION)[number], string> = {
  presencial: "Presencial",
  telefono: "Llamada telefónica",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  correo: "Correo electrónico",
  otro: "Otro",
};

export type EstadoPermiso = "pendiente" | "aprobado" | "rechazado" | "observado" | "cancelado";
