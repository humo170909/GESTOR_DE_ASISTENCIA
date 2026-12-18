import "server-only";
import { admin } from "@/lib/supabase/admin";
import { horarioDelDia, minutosTardanza, PENDIENTE, textoHorario, type HorarioDia, type VersionHorario } from "@/lib/horarios";
import { fmtFecha, fmtHora, horaAMinutos, hoyLima, minutosDelDiaLima } from "@/lib/time";
import { avisoEntrada, avisoSalida, type Persona } from "@/lib/telegram/avisos";
import { avisar } from "@/lib/telegram/bots";
import type { Asistencia } from "@/types";

export type Origen = "web" | "manual"; // la asistencia se registra solo en la plataforma
export type Tardanza = { asistenciaId: string; minutos: number; programada: string; hora: string };
export type Resultado = { ok: boolean; mensaje: string; tardanza?: Tardanza };

/** Tolerancia configurada por el administrador (null = aún pendiente: no se inventa). */
export async function toleranciaActual(): Promise<number | null> {
  const { data } = await admin().from("configuracion").select("valor").eq("clave", "tolerancia_tardanza").maybeSingle();
  const m = (data?.valor as { minutos?: number } | undefined)?.minutos;
  return typeof m === "number" ? m : null;
}

/** Horario vigente del colaborador en una fecha (según sus versiones). */
export async function horarioDeFecha(colaboradorId: string, fecha: string): Promise<HorarioDia> {
  const { data } = await admin().rpc("horario_efectivo", { p_colab: colaboradorId, p_fecha: fecha });
  const fila = data as VersionHorario | null;
  return fila?.id ? horarioDelDia([fila], fecha) : { estado: "pendiente" };
}

export type Evaluacion = {
  evaluacion: "puntual" | "tarde" | "sin_horario" | "sin_tolerancia";
  programadaEntrada: string | null;
  programadaSalida: string | null;
  minutos: number;
  tolerancia: number | null;
};

/** Compara la hora real con el horario programado aplicando la tolerancia. */
export function evaluarEntrada(h: HorarioDia, tolerancia: number | null, realMin: number): Evaluacion {
  if (h.estado !== "laborable") return { evaluacion: "sin_horario", programadaEntrada: null, programadaSalida: null, minutos: 0, tolerancia };
  const base = { programadaEntrada: h.entrada, programadaSalida: h.salida, tolerancia };
  const m = minutosTardanza(h.entrada, tolerancia, realMin);
  if (m === null) return { ...base, evaluacion: "sin_tolerancia", minutos: 0 }; // sin tolerancia configurada no se evalúa
  return { ...base, evaluacion: m > 0 ? "tarde" : "puntual", minutos: m };
}

type ColaboradorAviso = { id: string; nombres: string; apellidos: string; estado_laboral: string; cargo: string; perfil: { rol: string } | null };

async function cargarColaborador(id: string) {
  const { data } = await admin().from("colaboradores").select("id,nombres,apellidos,estado_laboral,cargo,perfil:perfiles(rol)").eq("id", id).maybeSingle();
  return data as unknown as ColaboradorAviso | null;
}

const persona = (c: ColaboradorAviso): Persona => ({ nombre: `${c.nombres} ${c.apellidos}`, rol: c.perfil?.rol ?? null, cargo: c.cargo });

async function ausenciaVigente(colaboradorId: string, fecha: string) {
  const { data } = await admin()
    .from("ausencias")
    .select("tipo")
    .eq("colaborador_id", colaboradorId)
    .lte("fecha_inicio", fecha)
    .gte("fecha_fin", fecha)
    .limit(1)
    .maybeSingle();
  return data?.tipo as string | undefined;
}

/** Registra la entrada del día comparando con el horario del colaborador. */
export async function marcarEntrada(colaboradorId: string, origen: Origen): Promise<Resultado> {
  const c = await cargarColaborador(colaboradorId);
  if (!c) return { ok: false, mensaje: "No se encontró tu registro de colaborador." };
  if (c.estado_laboral !== "activo") return { ok: false, mensaje: "Tu estado laboral no permite registrar asistencia." };

  const ahora = new Date();
  const hoy = hoyLima(ahora);
  const h = await horarioDeFecha(c.id, hoy);
  if (h.estado === "descanso") {
    return { ok: false, mensaje: "Hoy figura como día de descanso en tu horario. Si vas a trabajar, avisa a tu supervisora." };
  }
  const aus = await ausenciaVigente(c.id, hoy);
  if (aus) return { ok: false, mensaje: `Tienes un registro de ${aus} para hoy; no necesitas marcar entrada.` };

  const { data: previa } = await admin().from("asistencias").select("id,entrada").eq("colaborador_id", c.id).eq("fecha", hoy).maybeSingle();
  if (previa?.entrada) return { ok: false, mensaje: `Ya registraste tu entrada hoy a las ${fmtHora(previa.entrada)}.` };

  const tolerancia = await toleranciaActual();
  const ev = evaluarEntrada(h, tolerancia, minutosDelDiaLima(ahora));
  const tarde = ev.evaluacion === "tarde";

  const fila = {
    colaborador_id: c.id,
    fecha: hoy,
    hora_programada_entrada: ev.programadaEntrada,
    hora_programada_salida: ev.programadaSalida,
    entrada: ahora.toISOString(),
    minutos_tardanza: ev.minutos,
    tolerancia_aplicada: ev.tolerancia,
    evaluacion: ev.evaluacion,
    estado: tarde ? "tarde" : "presente",
    origen,
  };
  const q = previa ? admin().from("asistencias").update(fila).eq("id", previa.id) : admin().from("asistencias").insert(fila);
  const { data: guardada, error } = await q.select("id").single();
  if (error || !guardada) {
    if (error?.code === "23505") return { ok: false, mensaje: "Tu entrada de hoy ya estaba registrada." };
    console.error("[asistencia:entrada]", error?.message);
    return { ok: false, mensaje: "No se pudo registrar la entrada. Inténtalo nuevamente." };
  }

  const hora = fmtHora(ahora.toISOString());
  avisar(avisoEntrada(persona(c), fmtFecha(hoy), hora, { evaluacion: ev.evaluacion, programada: ev.programadaEntrada, minutos: ev.minutos, tolerancia: ev.tolerancia }));
  if (ev.evaluacion === "sin_horario") {
    return { ok: true, mensaje: `Entrada registrada a las ${hora}. ${PENDIENTE}: aún no se evalúa tu puntualidad.` };
  }
  if (ev.evaluacion === "sin_tolerancia") {
    return { ok: true, mensaje: `Entrada registrada a las ${hora}. La tolerancia de tardanza aún no está configurada: no se evaluó tu puntualidad.` };
  }
  if (tarde) {
    return {
      ok: true,
      mensaje: `Entrada registrada a las ${hora}. Tardanza de ${ev.minutos} minutos (horario ${ev.programadaEntrada}, tolerancia ${ev.tolerancia} min).`,
      tardanza: { asistenciaId: guardada.id, minutos: ev.minutos, programada: ev.programadaEntrada!, hora },
    };
  }
  return { ok: true, mensaje: `✅ Entrada registrada a las ${hora}. ¡Llegaste puntual!` };
}

/** Registra la salida del día. */
export async function marcarSalida(colaboradorId: string, origen: Origen): Promise<Resultado> {
  void origen;
  const c = await cargarColaborador(colaboradorId);
  if (!c) return { ok: false, mensaje: "No se encontró tu registro de colaborador." };
  if (c.estado_laboral !== "activo") return { ok: false, mensaje: "Tu estado laboral no permite registrar asistencia." };

  const ahora = new Date();
  const hoy = hoyLima(ahora);
  const { data: fila } = await admin()
    .from("asistencias")
    .select("id,entrada,salida,hora_programada_salida")
    .eq("colaborador_id", c.id)
    .eq("fecha", hoy)
    .maybeSingle();
  if (!fila?.entrada) return { ok: false, mensaje: "Primero debes registrar tu entrada de hoy." };
  if (fila.salida) return { ok: false, mensaje: `Ya registraste tu salida hoy a las ${fmtHora(fila.salida)}.` };

  const real = minutosDelDiaLima(ahora);
  const anticipada = fila.hora_programada_salida ? Math.max(0, horaAMinutos(fila.hora_programada_salida) - real) : 0;

  const { error } = await admin()
    .from("asistencias")
    .update({ salida: ahora.toISOString(), minutos_salida_anticipada: anticipada })
    .eq("id", fila.id)
    .is("salida", null);
  if (error) {
    console.error("[asistencia:salida]", error.message);
    return { ok: false, mensaje: "No se pudo registrar la salida. Inténtalo nuevamente." };
  }

  const hora = fmtHora(ahora.toISOString());
  const trabajado = Math.max(0, Math.round((ahora.getTime() - new Date(fila.entrada).getTime()) / 60000));
  avisar(avisoSalida(persona(c), fmtFecha(hoy), hora, fmtHora(fila.entrada), trabajado, anticipada));
  if (anticipada > 0) {
    return { ok: true, mensaje: `Salida registrada a las ${hora}. Saliste ${anticipada} minutos antes de tu hora programada.` };
  }
  return { ok: true, mensaje: `✅ Salida registrada a las ${hora}. ¡Hasta mañana!` };
}

export async function estadoDeHoy(colaboradorId: string): Promise<string> {
  const hoy = hoyLima();
  const h = await horarioDeFecha(colaboradorId, hoy);
  const encabezado = h.estado === "pendiente" ? PENDIENTE : `Horario de hoy: ${textoHorario(h)}`;
  const { data } = await admin()
    .from("asistencias")
    .select("id,entrada,salida,estado,minutos_tardanza")
    .eq("colaborador_id", colaboradorId)
    .eq("fecha", hoy)
    .maybeSingle<Pick<Asistencia, "id" | "entrada" | "salida" | "estado" | "minutos_tardanza">>();
  if (!data?.entrada) {
    const aus = await ausenciaVigente(colaboradorId, hoy);
    return `${encabezado}\n${aus ? `Hoy tienes registrado: ${aus}.` : "Aún no registraste tu entrada hoy."}`;
  }
  const partes = [encabezado, `Entrada: ${fmtHora(data.entrada)}${data.minutos_tardanza > 0 ? ` (tardanza ${data.minutos_tardanza} min)` : ""}`];
  if (data.minutos_tardanza > 0) {
    const { data: j } = await admin().from("justificaciones_tardanza").select("estado_revision").eq("asistencia_id", data.id).maybeSingle();
    partes.push(j ? `Justificación: registrada (${j.estado_revision})` : "Justificación: pendiente");
  }
  partes.push(data.salida ? `Salida: ${fmtHora(data.salida)}` : "Salida: pendiente");
  return partes.join("\n");
}
