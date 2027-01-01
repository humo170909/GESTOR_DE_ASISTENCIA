"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import { notificar } from "@/components/ui/Avisos";
import { Insignia } from "@/components/ui";
import { modificarAsistenciaAction } from "@/features/asistencia/actions";
import { DIAS_ATRAS_SUPERVISORA, ESTADO_REGISTRO_LABEL, ESTADOS_REGISTRO, ESTADOS_SUPERVISORA, SIN_HORAS, type EstadoRegistro } from "@/lib/asistencia/evaluacion";
import { ESTADOS } from "@/lib/asistencia/estados";
import type { Dia } from "@/lib/asistencia/puntualidad";
import { DIAS_CORTOS } from "@/lib/horarios";
import { fmtFecha, fmtHora, isoDiaSemana, sumarDias } from "@/lib/time";

export type Editor = { nombre: string; rol: "administrador" | "supervisor"; hoy: string };
export type Seleccion = { colaboradorId: string; nombre: string; propio: boolean; fecha: string; dia: Dia | null };

/** Motivo por el que este usuario solo puede consultar el día (la base vuelve a comprobarlo). */
function bloqueo(s: Seleccion, editor: Editor): string | null {
  if (editor.rol !== "supervisor") return null;
  if (s.propio) return "No puedes modificar tus propios registros: pídelo al administrador.";
  if (s.fecha < sumarDias(editor.hoy, -DIAS_ATRAS_SUPERVISORA)) return `La supervisora solo modifica registros de los últimos ${DIAS_ATRAS_SUPERVISORA} días.`;
  const estado = s.dia?.registro?.estado;
  if (estado === "permiso" || estado === "descanso" || estado === "vacaciones") return "Los permisos, descansos y vacaciones solo los modifica el administrador.";
  return null;
}

const resumen = (estado: string, entrada: string, salida: string) =>
  `${estado}${entrada ? ` · ${entrada}${salida ? `–${salida}` : " (sin salida)"}` : ""}`;

function Formulario({ s, editor, cerrar }: { s: Seleccion; editor: Editor; cerrar: () => void }) {
  const previo = s.dia?.registro ?? null;
  const previoEntrada = s.dia?.entrada ? fmtHora(s.dia.entrada) : "";
  const previoSalida = s.dia?.salida ? fmtHora(s.dia.salida) : "";
  const inicial: EstadoRegistro = !previo || previo.estado === "tarde" ? "presente" : previo.estado;
  const [estado, setEstado] = useState<EstadoRegistro>(inicial);
  const [entrada, setEntrada] = useState(previoEntrada);
  const [salida, setSalida] = useState(previoSalida);
  const [observacion, setObservacion] = useState(previo?.observacion ?? "");
  const [motivo, setMotivo] = useState("");
  const [paso, setPaso] = useState<"form" | "confirmar">("form");
  const [aviso, setAviso] = useState("");

  const [resultado, accion, pendiente] = useActionState(
    async (prev: Parameters<typeof modificarAsistenciaAction>[0], fd: FormData) => {
      const r = await modificarAsistenciaAction(prev, fd);
      if (r.ok) {
        notificar(r.message ?? "Cambio guardado.");
        cerrar();
      }
      return r;
    },
    {},
  );

  const soloLectura = bloqueo(s, editor);
  const opciones = editor.rol === "supervisor" ? ESTADOS_SUPERVISORA : [...ESTADOS_REGISTRO];
  const sinHoras = SIN_HORAS.includes(estado);
  const nuevaEntrada = sinHoras ? "" : entrada;
  const nuevaSalida = sinHoras ? "" : salida;
  const motivoObligatorio = editor.rol === "supervisor" || !!previo;
  const original = previo ? resumen(previo.estado === "tarde" ? "Asistió con tardanza" : ESTADO_REGISTRO_LABEL[previo.estado], previoEntrada, previoSalida)
    : s.dia?.falta ? "Falta (sin registro)" : "Sin registro";
  const fechaLarga = `${DIAS_CORTOS[isoDiaSemana(s.fecha) - 1]} ${fmtFecha(s.fecha)}`;

  function revisar() {
    if (estado === "presente" && !entrada) return setAviso("Indica la hora de entrada.");
    if (nuevaSalida && !nuevaEntrada) return setAviso("Para indicar la salida registra también la entrada.");
    if (nuevaSalida && nuevaSalida <= nuevaEntrada) return setAviso("La hora de salida debe ser posterior a la de entrada.");
    if (previo && estado === inicial && nuevaEntrada === previoEntrada && nuevaSalida === previoSalida && observacion === (previo.observacion ?? "")) {
      return setAviso("No hiciste ningún cambio.");
    }
    if (motivoObligatorio && motivo.trim().length < 5) return setAviso("Escribe el motivo de la modificación (mínimo 5 caracteres).");
    setAviso("");
    setPaso("confirmar");
  }

  const fila = (t: string, v: React.ReactNode, destacar = false) => (
    <div className="flex justify-between gap-3"><dt className="text-muted">{t}</dt><dd className={`text-right font-semibold ${destacar ? "text-primary" : ""}`}>{v}</dd></div>
  );

  return (
    <form action={accion}>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="text-base font-bold">{soloLectura ? "Detalle del día" : paso === "confirmar" ? "Confirmar modificación" : "Modificar asistencia"}</h2>
        <button type="button" className="btn btn-sm" style={{ width: 30, padding: 0 }} onClick={cerrar} aria-label="Cerrar"><X size={16} /></button>
      </div>
      <div className="grid gap-4 overflow-y-auto p-5" style={{ maxHeight: "calc(92dvh - 72px)" }}>
        <input type="hidden" name="colaborador_id" value={s.colaboradorId} />
        <input type="hidden" name="fecha" value={s.fecha} />
        <input type="hidden" name="estado" value={estado} />
        <input type="hidden" name="entrada" value={nuevaEntrada} />
        <input type="hidden" name="salida" value={nuevaSalida} />
        <input type="hidden" name="observacion" value={observacion} />
        <input type="hidden" name="motivo" value={motivo} />
        <input type="hidden" name="previo_estado" value={previo?.estado ?? ""} />
        <input type="hidden" name="previo_entrada" value={previoEntrada} />
        <input type="hidden" name="previo_salida" value={previoSalida} />

        <dl className="grid gap-2 rounded-lg border border-line p-4 text-[13px]">
          {fila("Colaborador afectado", s.nombre)}
          {fila("Fecha", fechaLarga)}
          {fila("Registro original", original)}
          {paso === "confirmar" && fila("Nuevo registro", resumen(ESTADO_REGISTRO_LABEL[estado], nuevaEntrada, nuevaSalida), true)}
          {paso === "confirmar" && fila("Usuario que realiza el cambio", `${editor.nombre} (${editor.rol === "supervisor" ? "Supervisora" : "Administrador"})`)}
          {paso === "confirmar" && fila("Motivo de la modificación", motivo.trim() || "—")}
        </dl>

        {paso === "form" && (
          <>
            {s.dia && (
              <p className="flex flex-wrap gap-1.5">
                {s.dia.estados.map((e) => <Insignia key={e} tono={ESTADOS[e].tono}>{ESTADOS[e].texto}</Insignia>)}
                {s.dia.minutosTardanza > 0 && (
                  <Insignia tono={s.dia.justificacion && s.dia.justificacion.estado_revision !== "observada" ? "ok" : "bad"}>
                    {s.dia.justificacion ? `Justificación ${s.dia.justificacion.estado_revision}` : "Sin justificar"}
                  </Insignia>
                )}
              </p>
            )}
            {s.dia?.justificacion && <p className="text-[12px] text-muted">Motivo de la tardanza: {s.dia.justificacion.motivo}</p>}
            {soloLectura ? (
              <>
                {s.dia?.observaciones.length ? <p className="text-[12px] text-muted">{s.dia.observaciones.join(" · ")}</p> : null}
                <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">{soloLectura}</p>
              </>
            ) : (
              <>
                <label>
                  <span className="label">Nuevo estado</span>
                  <select className="input" value={estado} onChange={(e) => setEstado(e.target.value as EstadoRegistro)}>
                    {opciones.map((o) => <option key={o} value={o}>{ESTADO_REGISTRO_LABEL[o]}</option>)}
                  </select>
                </label>
                {!sinHoras && (
                  <div className="grid grid-cols-2 gap-4">
                    <label><span className="label">Entrada</span><input type="time" className="input" value={entrada} onChange={(e) => setEntrada(e.target.value)} /></label>
                    <label><span className="label">Salida</span><input type="time" className="input" value={salida} onChange={(e) => setSalida(e.target.value)} /></label>
                  </div>
                )}
                <label><span className="label">Observación (opcional)</span><textarea rows={2} maxLength={300} className="input" value={observacion} onChange={(e) => setObservacion(e.target.value)} /></label>
                <label>
                  <span className="label">Motivo de la modificación {motivoObligatorio ? "(obligatorio)" : "(opcional)"}</span>
                  <textarea rows={2} maxLength={300} className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                </label>
                <p className="text-[12px] text-muted">La tardanza solo se vuelve a calcular si cambias la hora de entrada, con el horario de ese día y la tolerancia.</p>
              </>
            )}
          </>
        )}

        {paso === "confirmar" && <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] font-semibold text-warn">¿Estás segura de que deseas modificar este registro?</p>}
        {(aviso || resultado.error) && (
          <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {aviso || resultado.error}</p>
        )}

        {!soloLectura && (
          <div className="flex flex-wrap justify-end gap-2">
            <button key="cancelar" type="button" className="btn" onClick={cerrar}>Cancelar</button>
            {paso === "form" ? (
              <button key="revisar" type="button" className="btn btn-primary" onClick={revisar}>Revisar cambio</button>
            ) : (
              <>
                <button key="volver" type="button" className="btn" onClick={() => setPaso("form")}>Volver</button>
                <button key="confirmar" type="submit" className="btn btn-primary" disabled={pendiente}>
                  {pendiente && <Loader2 size={16} className="animate-spin" />} Confirmar modificación
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </form>
  );
}

/** Una sola ventana para toda la tabla: se reinicia con cada celda elegida. */
export function ModificarAsistencia({ seleccion, editor, cerrar }: { seleccion: Seleccion | null; editor: Editor; cerrar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (seleccion && !ref.current?.open) ref.current?.showModal();
    if (!seleccion && ref.current?.open) ref.current.close();
  }, [seleccion]);
  return (
    <dialog ref={ref} className="modal" onClose={cerrar}>
      {seleccion && <Formulario key={`${seleccion.colaboradorId}-${seleccion.fecha}`} s={seleccion} editor={editor} cerrar={cerrar} />}
    </dialog>
  );
}
