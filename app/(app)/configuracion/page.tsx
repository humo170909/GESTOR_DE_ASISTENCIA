import Link from "next/link";
import { Plus, Timer, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Progreso, Seccion, Vacio } from "@/components/ui";
import { crearMetaAction, eliminarMetaAction } from "@/features/metas/actions";
import { fmtFecha, hoyLima, soles, sumarDias } from "@/lib/time";
import { guardarToleranciaAction } from "@/features/rrhh/actions";
import { toleranciaActual } from "@/lib/asistencia/core";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { IntegracionesTelegram } from "@/features/telegram/IntegracionesTelegram";

export const metadata = { title: "Configuración — KRD" };

export default async function ConfiguracionPage() {
  await requireModulo("configuracion");
  const tolerancia = await toleranciaActual();
  const hoy = hoyLima();
  const [{ data: mData }, { data: sData }] = await Promise.all([
    admin().from("metas").select("id,periodo,vendedor_id,monto,fecha_inicio,fecha_fin,supervisor:perfiles(nombre)").gte("fecha_fin", sumarDias(hoy, -35)).order("fecha_fin", { ascending: false }).limit(40),
    admin().from("perfiles").select("id,nombre").eq("rol", "supervisor").eq("activo", true).order("nombre"),
  ]);
  const metas = (mData ?? []) as unknown as { id: string; periodo: string; vendedor_id: string | null; monto: number; fecha_inicio: string; fecha_fin: string; supervisor: { nombre: string } | null }[];
  const acumulados = await Promise.all(metas.map(async (m) => {
    const { data } = await admin().rpc("ingresos_acumulados", { p_desde: m.fecha_inicio, p_hasta: m.fecha_fin, p_supervisor: m.vendedor_id });
    return Number(data ?? 0);
  }));

  return (
    <>
      <PageHeader titulo="Configuración" descripcion="Tolerancia de tardanza, metas e integraciones de Telegram." />

      <Seccion titulo="Tolerancia de tardanza" descripcion="Minutos de gracia después de la hora de entrada programada. Es única para todo el personal.">
        <p className={`mb-4 flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] ${tolerancia === null ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok"}`}>
          <Timer size={16} /> {tolerancia === null ? "Pendiente de configuración: mientras no se establezca, no se calculan tardanzas." : `Tolerancia actual: ${tolerancia} minuto(s).`}
        </p>
        <ActionForm action={guardarToleranciaAction} submitLabel={tolerancia === null ? "Establecer tolerancia" : "Actualizar tolerancia"} reset={false}>
          <Campo etiqueta="Tolerancia (minutos)" ayuda="Ejemplo: horario 08:00 y tolerancia 5 → un ingreso a las 08:17 registra 12 minutos de tardanza (17 − 5). Usa 0 si no hay tolerancia.">
            <input name="minutos" type="number" min={0} max={120} step={1} required defaultValue={tolerancia ?? ""} className="input" style={{ maxWidth: 160 }} />
          </Campo>
        </ActionForm>
        <p className="mt-3 text-[12px] text-muted">Los horarios se configuran por colaborador en <Link href="/horarios" className="font-semibold text-primary underline">Horarios</Link>. Cada cambio queda auditado con el valor anterior.</p>
      </Seccion>

      <Seccion
        titulo="Metas de ingresos"
        descripcion="Se miden con los ingresos del registro diario. Solo el administrador las administra."
        acciones={
          <DialogButton label={<><Plus size={16} /> Nueva meta</>} title="Nueva meta">
            <ActionForm action={crearMetaAction} submitLabel="Crear meta">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo etiqueta="Periodo"><select name="periodo" className="input" defaultValue="mensual"><option value="diaria">Diaria</option><option value="semanal">Semanal</option><option value="mensual">Mensual</option></select></Campo>
                <Campo etiqueta="Fecha de referencia" ayuda="Día, semana o mes que contiene esta fecha."><input name="fecha_ref" type="date" required defaultValue={hoy} className="input" /></Campo>
              </div>
              <Campo etiqueta="Monto de la meta (S/)"><input name="monto" type="number" step="0.01" min="1" required className="input" /></Campo>
              <Campo etiqueta="Aplicar a">
                <select name="supervisor_id" className="input" defaultValue="">
                  <option value="">Meta general de la empresa</option>
                  {((sData ?? []) as { id: string; nombre: string }[]).map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
                </select>
              </Campo>
            </ActionForm>
          </DialogButton>
        }
      >
        {metas.length === 0 ? <Vacio texto="No hay metas vigentes ni recientes." /> : (
          <div className="grid gap-4 md:grid-cols-2">
            {metas.map((m, i) => {
              const acum = acumulados[i];
              const pct = (acum / Number(m.monto)) * 100;
              const vigente = hoy >= m.fecha_inicio && hoy <= m.fecha_fin;
              return (
                <div key={m.id} className="rounded-lg border border-line p-4">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold capitalize">Meta {m.periodo}</p>
                      <p className="text-[12px] text-muted">{m.supervisor?.nombre ?? "Empresa (general)"} · {fmtFecha(m.fecha_inicio)}{m.fecha_fin !== m.fecha_inicio && ` – ${fmtFecha(m.fecha_fin)}`}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Insignia tono={pct >= 100 ? "ok" : vigente ? "info" : "warn"}>{pct >= 100 ? "Cumplida" : vigente ? "En curso" : "Finalizada"}</Insignia>
                      <ActionForm action={eliminarMetaAction} sinBoton className="">
                        <input type="hidden" name="id" value={m.id} />
                        <button className="btn btn-sm btn-danger" title="Eliminar meta" style={{ width: 28, padding: 0 }}><Trash2 size={13} /></button>
                      </ActionForm>
                    </div>
                  </div>
                  <div className="mb-1 flex items-baseline justify-between"><span className="font-display text-xl font-bold tabular-nums">{pct.toFixed(1)}%</span><span className="text-[12px] text-muted">{soles(acum)} de {soles(m.monto)}</span></div>
                  <Progreso valor={pct} tono={pct >= 100 ? "ok" : "primary"} />
                  <p className="mt-2 text-[12px] text-muted">Falta {soles(Math.max(0, Number(m.monto) - acum))}</p>
                </div>
              );
            })}
          </div>
        )}
      </Seccion>

      <IntegracionesTelegram />
    </>
  );
}
