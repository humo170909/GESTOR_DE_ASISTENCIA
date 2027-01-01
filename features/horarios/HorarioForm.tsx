"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { AlertCircle, CalendarClock, CheckCircle2, Loader2, X } from "lucide-react";
import { guardarHorarioColaboradorAction } from "./actions";
import { notificar } from "@/components/ui/Avisos";
import { DIAS_CORTOS, horarioDelDia, textoHorario, type VersionHorario } from "@/lib/horarios";

type Colab = { id: string; nombre: string };
type Modo = "regular" | "solo_fecha" | "descanso";

export function HorarioForm({
  colaboradores,
  versiones,
  hoy,
  colaboradorFijo,
  etiqueta = "Asignar / modificar horario",
  pequeño = false,
  esSupervisora,
  usuario,
}: {
  colaboradores: Colab[];
  versiones: VersionHorario[];
  hoy: string;
  colaboradorFijo?: string;
  etiqueta?: string;
  pequeño?: boolean;
  esSupervisora: boolean;
  usuario: string;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [colabId, setColabId] = useState(colaboradorFijo ?? "");
  const [fecha, setFecha] = useState(hoy);
  const [modo, setModo] = useState<Modo>("regular");
  const [entrada, setEntrada] = useState("");
  const [salida, setSalida] = useState("");
  const [descIni, setDescIni] = useState("");
  const [descFin, setDescFin] = useState("");
  const [dias, setDias] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [motivo, setMotivo] = useState("");
  const [paso, setPaso] = useState<"form" | "confirmar">("form");
  const [aviso, setAviso] = useState("");

  const [estado, accion, pendiente] = useActionState(
    async (prev: Parameters<typeof guardarHorarioColaboradorAction>[0], fd: FormData) => {
      const r = await guardarHorarioColaboradorAction(prev, fd);
      if (r.ok) {
        setPaso("form");
        setMotivo("");
        notificar(r.message ?? "Horario guardado.");
        dialogo.current?.close();
      }
      return r;
    },
    {},
  );

  const colab = colaboradores.find((c) => c.id === colabId);
  const anterior = useMemo(
    () => (colabId && fecha ? horarioDelDia(versiones.filter((v) => v.colaborador_id === colabId), fecha) : null),
    [versiones, colabId, fecha],
  );
  const existe = !!anterior && anterior.estado !== "pendiente";

  const nuevoTexto =
    modo === "descanso"
      ? `Descanso (solo el ${fecha})`
      : `${entrada || "--:--"}–${salida || "--:--"}${descIni && descFin ? ` (descanso ${descIni}–${descFin})` : ""}${
          modo === "regular" ? ` · ${dias.slice().sort().map((d) => DIAS_CORTOS[d - 1]).join(", ")}` : ` · solo el ${fecha}`
        }`;

  function revisar() {
    if (!colabId) return setAviso("Selecciona el colaborador.");
    if (!fecha) return setAviso("Selecciona la fecha afectada.");
    if (modo !== "descanso") {
      if (!entrada || !salida) return setAviso("Indica la hora de entrada y de salida.");
      if (salida <= entrada) return setAviso("La hora de salida debe ser posterior a la de entrada.");
      if (!!descIni !== !!descFin) return setAviso("Indica el inicio y el fin del descanso.");
    }
    if (modo === "regular" && dias.length === 0) return setAviso("Selecciona al menos un día laborable.");
    setAviso("");
    setPaso("confirmar");
  }

  const motivoOk = motivo.trim().length >= 5;
  const puedeConfirmar = existe ? motivoOk : true;

  return (
    <>
      <button type="button" className={`btn ${pequeño ? "btn-sm" : "btn-primary"}`} onClick={() => dialogo.current?.showModal()}>
        <CalendarClock size={pequeño ? 14 : 16} /> {etiqueta}
      </button>
      <dialog ref={dialogo} className="modal" onClose={() => setPaso("form")}>
        <form action={accion}>
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-base font-bold">
              {paso === "confirmar" ? (existe ? "Modificar horario del colaborador" : "Asignar horario del colaborador") : "Horario del colaborador"}
            </h2>
            <button type="button" className="btn btn-sm" style={{ width: 30, padding: 0 }} onClick={() => dialogo.current?.close()} aria-label="Cerrar">
              <X size={16} />
            </button>
          </div>

          <div className="overflow-y-auto p-5" style={{ maxHeight: "calc(100vh - 170px)" }}>
            {/* Datos enviados al servidor (siempre presentes) */}
            <input type="hidden" name="colaborador_id" value={colabId} />
            <input type="hidden" name="fecha" value={fecha} />
            <input type="hidden" name="modo" value={modo} />
            <input type="hidden" name="entrada" value={modo === "descanso" ? "" : entrada} />
            <input type="hidden" name="salida" value={modo === "descanso" ? "" : salida} />
            <input type="hidden" name="desc_ini" value={modo === "descanso" ? "" : descIni} />
            <input type="hidden" name="desc_fin" value={modo === "descanso" ? "" : descFin} />
            {modo === "regular" && dias.map((d) => <input key={d} type="hidden" name="dias" value={d} />)}

            <div className={paso === "form" ? "grid gap-4" : "hidden"}>
              {!colaboradorFijo && (
                <label>
                  <span className="label">Colaborador</span>
                  <select className="input" value={colabId} onChange={(e) => setColabId(e.target.value)}>
                    <option value="">Selecciona…</option>
                    {colaboradores.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                </label>
              )}
              {colaboradorFijo && <p className="rounded-lg bg-surface-2 px-3 py-2 font-semibold">{colab?.nombre}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  <span className="label">Fecha afectada</span>
                  <input type="date" className="input" value={fecha} min={esSupervisora ? hoy : undefined} onChange={(e) => setFecha(e.target.value)} />
                </label>
                <label>
                  <span className="label">Tipo de registro</span>
                  <select className="input" value={modo} onChange={(e) => setModo(e.target.value as Modo)}>
                    <option value="regular">Horario regular desde esta fecha</option>
                    <option value="solo_fecha">Horario solo para esta fecha</option>
                    <option value="descanso">Día de descanso (solo esta fecha)</option>
                  </select>
                </label>
              </div>
              {modo !== "descanso" && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label><span className="label">Hora de entrada</span><input type="time" className="input" value={entrada} onChange={(e) => setEntrada(e.target.value)} /></label>
                    <label><span className="label">Hora de salida</span><input type="time" className="input" value={salida} onChange={(e) => setSalida(e.target.value)} /></label>
                    <label><span className="label">Descanso: inicio (opcional)</span><input type="time" className="input" value={descIni} onChange={(e) => setDescIni(e.target.value)} /></label>
                    <label><span className="label">Descanso: fin</span><input type="time" className="input" value={descFin} onChange={(e) => setDescFin(e.target.value)} /></label>
                  </div>
                  {modo === "regular" && (
                    <fieldset>
                      <legend className="label">Días laborables (los demás son de descanso)</legend>
                      <div className="flex flex-wrap gap-3">
                        {DIAS_CORTOS.map((nombre, i) => (
                          <label key={nombre} className="flex items-center gap-1.5 text-[13px]">
                            <input
                              type="checkbox"
                              checked={dias.includes(i + 1)}
                              onChange={(e) => setDias((p) => (e.target.checked ? [...p, i + 1] : p.filter((x) => x !== i + 1)))}
                            />{" "}
                            {nombre}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </>
              )}
              {anterior && colabId && (
                <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12px] text-muted">
                  Horario vigente en esa fecha: <b className="text-fg">{textoHorario(anterior)}</b>
                </p>
              )}
              {aviso && <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {aviso}</p>}
              <button type="button" className="btn btn-primary" onClick={revisar}>Revisar y continuar</button>
            </div>

            <div className={paso === "confirmar" ? "grid gap-4" : "hidden"}>
              <dl className="grid gap-2 rounded-lg border border-line p-4 text-[13px]">
                <div className="flex justify-between gap-3"><dt className="text-muted">Colaborador</dt><dd className="text-right font-semibold">{colab?.nombre}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Horario anterior</dt><dd className="text-right font-semibold">{anterior ? textoHorario(anterior) : "—"}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Nuevo horario</dt><dd className="text-right font-semibold text-primary">{nuevoTexto}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Fecha afectada</dt><dd className="text-right font-semibold">{fecha}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Usuario que realiza el cambio</dt><dd className="text-right font-semibold">{usuario} ({esSupervisora ? "Supervisora" : "Administrador"})</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Motivo</dt><dd className="text-right font-semibold">{motivo.trim() || "—"}</dd></div>
              </dl>
              <label>
                <span className="label">Motivo de la modificación {existe ? "(obligatorio)" : "(opcional)"}</span>
                <textarea name="motivo" rows={3} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} className="input" required={existe} />
                {existe && !motivoOk && <span className="mt-1 block text-[11px] text-warn">Escribe el motivo (mínimo 5 caracteres) para poder confirmar.</span>}
              </label>
              <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">
                {existe
                  ? "¿Estás segura de que deseas modificar este registro? La acción quedará en el historial administrativo."
                  : "Este horario quedará registrado en el historial administrativo."}
              </p>
              {estado.error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {estado.error}</p>}
              {estado.ok && estado.message && <p role="status" className="flex items-start gap-2 rounded-lg bg-ok-soft px-3 py-2 text-[13px] text-ok"><CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {estado.message}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn" onClick={() => { setPaso("form"); dialogo.current?.close(); }}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={pendiente || !puedeConfirmar}>
                  {pendiente && <Loader2 size={16} className="animate-spin" />} {existe ? "Confirmar modificación" : "Confirmar registro"}
                </button>
              </div>
            </div>
          </div>
        </form>
      </dialog>
    </>
  );
}
