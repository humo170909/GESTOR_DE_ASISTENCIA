import "server-only";
import { ipCliente } from "@/lib/ip";
import { admin } from "@/lib/supabase/admin";

type Evento = {
  usuario_id?: string | null;
  accion: string;
  entidad?: string;
  entidad_id?: string;
  detalle?: Record<string, unknown>;
  anterior?: unknown;
  nuevo?: unknown;
  motivo?: string;
};

export { ipCliente };

/** Registro de auditoría. Nunca debe romper la operación principal. */
export async function auditar(e: Evento): Promise<void> {
  try {
    await admin()
      .from("auditoria")
      .insert({
        usuario_id: e.usuario_id ?? null,
        accion: e.accion,
        entidad: e.entidad ?? null,
        entidad_id: e.entidad_id ?? null,
        detalle: e.detalle ?? null,
        anterior: e.anterior ?? null,
        nuevo: e.nuevo ?? null,
        motivo: e.motivo ?? null,
        ip: await ipCliente(),
      });
  } catch (err) {
    console.error("[auditoria]", err instanceof Error ? err.message : err);
  }
}
