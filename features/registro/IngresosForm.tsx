"use client";

import { useActionState, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Save } from "lucide-react";
import { guardarIngresosAction } from "./actions";
import { MEDIOS_INGRESO, MEDIO_LABEL, type MedioIngreso } from "@/types";

type Valores = Record<MedioIngreso, number>;

const soles = (n: number) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(n);
const num = (s: string) => {
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function IngresosForm({
  fecha,
  supervisorId,
  valores,
  observaciones,
  deshabilitado,
  requiereMotivo,
}: {
  fecha: string;
  supervisorId: string;
  valores: Valores;
  observaciones: string;
  deshabilitado: boolean;
  requiereMotivo: boolean;
}) {
  const [estado, accion, pendiente] = useActionState(guardarIngresosAction, {});
  const [v, setV] = useState<Record<MedioIngreso, string>>(
    Object.fromEntries(MEDIOS_INGRESO.map((m) => [m, valores[m] ? String(valores[m]) : ""])) as Record<MedioIngreso, string>,
  );
  const total = MEDIOS_INGRESO.reduce((s, m) => s + num(v[m]), 0);

  return (
    <form action={accion} className="grid gap-4">
      <input type="hidden" name="fecha" value={fecha} />
      <input type="hidden" name="supervisor_id" value={supervisorId} />
      <fieldset disabled={deshabilitado} className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {MEDIOS_INGRESO.map((m) => (
            <label key={m}>
              <span className="label">{MEDIO_LABEL[m]} (S/)</span>
              <input
                name={m}
                type="number"
                inputMode="decimal"
                min="0"
                max="9999999"
                step="0.01"
                placeholder="0.00"
                value={v[m]}
                onChange={(e) => setV((p) => ({ ...p, [m]: e.target.value }))}
                className="input tabular-nums"
              />
            </label>
          ))}
          <div className="col-span-2 flex flex-col justify-end rounded-lg bg-primary-soft px-4 py-2 lg:col-span-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">Total de ingresos</span>
            <span className="font-display text-xl font-bold tabular-nums" aria-live="polite">{soles(total)}</span>
          </div>
        </div>
        <label>
          <span className="label">Observaciones</span>
          <textarea name="observaciones" rows={2} maxLength={500} defaultValue={observaciones} className="input" />
        </label>
        {requiereMotivo && (
          <label>
            <span className="label">Motivo de la modificación (obligatorio)</span>
            <input name="motivo" required minLength={5} maxLength={300} className="input" />
          </label>
        )}
        <button type="submit" disabled={pendiente} className="btn btn-primary w-fit">
          {pendiente ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Guardar ingresos
        </button>
      </fieldset>
      {estado.error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {estado.error}</p>
      )}
      {estado.ok && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-ok-soft px-3 py-2 text-[13px] text-ok"><CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {estado.message}</p>
      )}
    </form>
  );
}
