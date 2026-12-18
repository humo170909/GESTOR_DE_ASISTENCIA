"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, LogIn, LogOut, MessageSquareWarning } from "lucide-react";
import { marcarMiEntradaAction, marcarMiSalidaAction } from "./actions";
import { registrarJustificacionAction } from "@/features/tardanzas/actions";

export type TardanzaPendiente = { asistenciaId: string; minutos: number; programada: string; hora: string; fecha?: string };

/** Ventana "Justificación de tardanza": el colaborador explica su tardanza (no la elimina). */
function JustificacionDialog({ tardanza, alCerrar }: { tardanza: TardanzaPendiente | null; alCerrar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [motivo, setMotivo] = useState("");
  const [estado, accion, pendiente] = useActionState(
    async (prev: Parameters<typeof registrarJustificacionAction>[0], fd: FormData) => {
      const r = await registrarJustificacionAction(prev, fd);
      if (r.ok) {
        setMotivo("");
        ref.current?.close();
      }
      return r;
    },
    {},
  );

  useEffect(() => {
    if (tardanza && !ref.current?.open) ref.current?.showModal();
  }, [tardanza]);

  return (
    <dialog ref={ref} className="modal" onClose={alCerrar}>
      <form action={accion}>
        <div className="flex items-center gap-2 border-b border-line px-5 py-4">
          <MessageSquareWarning size={18} className="text-warn" />
          <h2 className="text-base font-bold">Justificación de tardanza</h2>
        </div>
        <div className="grid gap-4 p-5">
          <input type="hidden" name="asistencia_id" value={tardanza?.asistenciaId ?? ""} />
          <p className="text-[13px]">
            Se ha detectado que su ingreso se realizó después del horario establecido. Por favor, indique el motivo de su tardanza.
          </p>
          {tardanza && (
            <dl className="grid grid-cols-3 gap-2 rounded-lg bg-surface-2 p-3 text-center text-[12px]">
              <div><dt className="text-muted">Hora programada</dt><dd className="font-bold tabular-nums">{tardanza.programada}</dd></div>
              <div><dt className="text-muted">Ingreso real</dt><dd className="font-bold tabular-nums">{tardanza.hora}</dd></div>
              <div><dt className="text-muted">Tardanza</dt><dd className="font-bold tabular-nums text-warn">{tardanza.minutos} min</dd></div>
            </dl>
          )}
          <label>
            <span className="label">Motivo de la tardanza (obligatorio)</span>
            <textarea name="motivo" required minLength={5} maxLength={500} rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} className="input" />
          </label>
          <p className="text-[11px] text-muted">La justificación no elimina la tardanza: será revisada por la administración.</p>
          {estado.error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {estado.error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>Cancelar</button>
            <button type="submit" className="btn btn-primary" disabled={pendiente || motivo.trim().length < 5}>
              {pendiente && <Loader2 size={16} className="animate-spin" />} Registrar justificación
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

export function MarcarAsistencia() {
  const [tardanza, setTardanza] = useState<TardanzaPendiente | null>(null);
  const [entrada, accionEntrada, pEntrada] = useActionState(async (): Promise<Awaited<ReturnType<typeof marcarMiEntradaAction>>> => {
    const r = await marcarMiEntradaAction();
    if (r.ok && r.extra) {
      setTardanza({ asistenciaId: String(r.extra.asistenciaId), minutos: Number(r.extra.minutos), programada: String(r.extra.programada), hora: String(r.extra.hora) });
    }
    return r;
  }, {});
  const [salida, accionSalida, pSalida] = useActionState(async () => marcarMiSalidaAction(), {});

  const mensajes = [entrada, salida];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <form action={accionEntrada}>
          <button className="btn btn-primary w-full" disabled={pEntrada}>{pEntrada ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />} Marcar entrada</button>
        </form>
        <form action={accionSalida}>
          <button className="btn w-full" disabled={pSalida}>{pSalida ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />} Marcar salida</button>
        </form>
      </div>
      {mensajes.map((m, i) => (
        <div key={i}>
          {m.error && <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {m.error}</p>}
          {m.ok && m.message && <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-ok-soft px-3 py-2 text-[13px] text-ok"><CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {m.message}</p>}
        </div>
      ))}
      <JustificacionDialog tardanza={tardanza} alCerrar={() => setTardanza(null)} />
    </>
  );
}

/** Tardanzas propias aún sin justificación (permite justificar si se cerró la ventana). */
export function TardanzasSinJustificar({ items }: { items: TardanzaPendiente[] }) {
  const [sel, setSel] = useState<TardanzaPendiente | null>(null);
  if (items.length === 0) return <p className="text-muted">No tienes tardanzas sin justificar.</p>;
  return (
    <>
      <ul className="grid gap-2">
        {items.map((t) => (
          <li key={t.asistenciaId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-[13px]">
            <span>{t.fecha} · programada {t.programada} · ingreso {t.hora} · <b className="text-warn">{t.minutos} min</b></span>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setSel(t)}>Justificar</button>
          </li>
        ))}
      </ul>
      <JustificacionDialog tardanza={sel} alCerrar={() => setSel(null)} />
    </>
  );
}
