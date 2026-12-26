import Link from "next/link";
import { AlarmClock, CalendarCheck, CalendarDays, CalendarX, ChevronLeft, ChevronRight, CircleCheck, DoorOpen, Percent, Timer, X } from "lucide-react";
import { Insignia, Seccion, StatCard, Vacio } from "@/components/ui";
import type { FichaColaborador } from "@/features/tardanzas/data";
import type { EstadoDia } from "@/lib/asistencia/puntualidad";
import { DIAS_CORTOS } from "@/lib/horarios";
import { fmtFecha, fmtHora, isoDiaSemana, mesAnterior, nombreMes } from "@/lib/time";

const ESTADOS: Record<EstadoDia, { texto: string; tono?: "ok" | "warn" | "bad" | "info" | "primary" }> = {
  puntual: { texto: "Puntual", tono: "ok" },
  tardanza: { texto: "Tardanza", tono: "warn" },
  falta: { texto: "Falta", tono: "bad" },
  salida_anticipada: { texto: "Salida anticipada", tono: "warn" },
  descanso: { texto: "Descanso" },
  permiso: { texto: "Permiso aprobado", tono: "info" },
  vacaciones: { texto: "Vacaciones", tono: "info" },
  justificacion: { texto: "Justificación administrativa", tono: "info" },
  sin_horario: { texto: "Sin horario configurado", tono: "primary" },
  sin_evaluar: { texto: "Asistió (sin evaluar)" },
  pendiente: { texto: "Pendiente de registro" },
  falta_no_computada: { texto: "Falta anotada (no computada)" },
};

const mesSiguiente = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
};

export function FichaIndividual({
  ficha, mes, mesMaximo, verDni, href,
}: {
  ficha: FichaColaborador;
  mes: string;
  mesMaximo: string;
  verDni: boolean;
  href: (cambios: { mes?: string; colaborador?: string | null }) => string;
}) {
  const i = ficha.indicadores;
  const datos = [
    ...(verDni ? [["DNI", ficha.dni]] : []),
    ["Cargo", ficha.cargo],
    ["Área", ficha.area],
    ["Mes consultado", nombreMes(mes)],
  ];

  return (
    <div id="ficha" className="grid scroll-mt-20 gap-4">
      <Seccion
        titulo={`${ficha.nombres} ${ficha.apellidos}`}
        descripcion="Ficha individual de puntualidad"
        acciones={
          <div className="flex flex-wrap gap-2">
            <Link className="btn btn-sm" href={`${href({ mes: mesAnterior(mes) })}#ficha`}><ChevronLeft size={14} /> Mes anterior</Link>
            {mes < mesMaximo && <Link className="btn btn-sm" href={`${href({ mes: mesSiguiente(mes) })}#ficha`}>Mes siguiente <ChevronRight size={14} /></Link>}
            <Link className="btn btn-sm" href={href({ colaborador: null })} scroll={false}><X size={14} /> Cerrar</Link>
          </div>
        }
      >
        <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {datos.map(([k, v]) => (
            <div key={k}><dt className="text-[11px] font-semibold uppercase text-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>
          ))}
        </dl>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
          <StatCard titulo="Puntualidad" valor={i.porcentaje === null ? "—" : `${i.porcentaje}%`} detalle={i.porcentaje === null ? "Sin datos suficientes" : `${i.puntuales} de ${i.evaluables} días evaluables`} icono={Percent} />
          <StatCard titulo="Días programados" valor={String(i.programados)} detalle="Hasta hoy" icono={CalendarDays} tono="accent" />
          <StatCard titulo="Días asistidos" valor={String(i.asistidos)} icono={CalendarCheck} tono="ok" />
          <StatCard titulo="Días puntuales" valor={String(i.puntuales)} icono={CircleCheck} tono="ok" />
          <StatCard titulo="Tardanzas" valor={String(i.tardanzas)} detalle={`${i.tardanzasJustificadas} justificadas · ${i.tardanzasNoJustificadas} no justificadas`} icono={AlarmClock} tono="warn" />
          <StatCard titulo="Minutos de tardanza" valor={String(i.minutosTardanza)} icono={Timer} tono="warn" />
          <StatCard titulo="Faltas" valor={String(i.faltas)} detalle="Hasta ayer, según horario" icono={CalendarX} tono="bad" />
          <StatCard titulo="Salidas anticipadas" valor={String(i.salidasAnticipadas)} icono={DoorOpen} tono="accent" />
          <StatCard titulo="Minutos de salida antic." valor={String(i.minutosAnticipada)} icono={Timer} tono="accent" />
        </div>
        <p className="mt-3 text-[12px] text-muted">
          Puntualidad = días puntuales ÷ días laborables con entrada evaluada. No cuentan los descansos, días sin horario, días futuros,
          permisos que cubren la hora de ingreso ni faltas (se muestran aparte). Justificar una tardanza no la convierte en puntual.
        </p>
      </Seccion>

      <Seccion titulo="Historial de asistencia" descripcion={nombreMes(mes)} sinPadding>
        {ficha.dias.length === 0 ? <Vacio texto="No hay días que mostrar en este mes." /> : (
          <table className="tbl">
            <thead>
              <tr><th>Fecha</th><th>Día</th><th>Entrada prog.</th><th>Entrada real</th><th>Salida prog.</th><th>Salida real</th><th className="num">Min. tarde</th><th>Estado</th><th>Justificación</th><th>Observaciones</th></tr>
            </thead>
            <tbody>
              {ficha.dias.map((d) => (
                <tr key={d.fecha}>
                  <td className="whitespace-nowrap">{fmtFecha(d.fecha)}</td>
                  <td>{DIAS_CORTOS[isoDiaSemana(d.fecha) - 1]}</td>
                  <td className="tabular-nums">{d.programadaEntrada ?? "—"}</td>
                  <td className="tabular-nums">{fmtHora(d.entrada)}</td>
                  <td className="tabular-nums">{d.programadaSalida ?? "—"}</td>
                  <td className="tabular-nums">{fmtHora(d.salida)}</td>
                  <td className="num">{d.minutosTardanza > 0 ? d.minutosTardanza : "—"}</td>
                  <td>
                    <span className="flex flex-wrap justify-end gap-1 sm:justify-start">
                      {d.estados.map((e) => <Insignia key={e} tono={ESTADOS[e].tono}>{ESTADOS[e].texto}</Insignia>)}
                    </span>
                  </td>
                  <td className="max-w-[220px] text-[12px]">
                    {d.justificacion ? <span>{d.justificacion.motivo} <span className="capitalize text-muted">({d.justificacion.estado_revision})</span></span>
                      : d.minutosTardanza > 0 ? <span className="text-warn">Sin justificar</span> : "—"}
                  </td>
                  <td className="max-w-[200px] text-[12px]">{d.observaciones.join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Seccion>
    </div>
  );
}
