import Link from "next/link";
import { CalendarPlus, Clock, UserCheck, UserMinus, UserX } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, PageHeader, Seccion, StatCard, Vacio } from "@/components/ui";
import { MiAsistencia } from "@/features/asistencia/MiAsistencia";
import { VistaDiaria, type FilaDiaria } from "@/features/asistencia/VistaDiaria";
import { VistaSemanal, type FilaSemanal } from "@/features/asistencia/VistaSemanal";
import type { Editor } from "@/features/asistencia/ModificarAsistencia";
import { registrarAusenciaAction } from "@/features/rrhh/actions";
import { asistenciaPeriodo } from "@/lib/asistencia/consultas";
import { toleranciaActual } from "@/lib/asistencia/core";
import { requireModulo } from "@/lib/auth/dal";
import { puede } from "@/lib/auth/permissions";
import { horarioDelDia, PENDIENTE, textoHorario } from "@/lib/horarios";
import { admin } from "@/lib/supabase/admin";
import { nombreCompleto } from "@/lib/texto";
import { fmtFecha, horaAMinutos, hoyLima, mesLima, minutosDelDiaLima, nombreMes, semanasDelMes } from "@/lib/time";
import { esFecha, esMes } from "@/lib/validacion";
import type { SessionUser } from "@/types";

export const metadata = { title: "Asistencia — KRD" };

type Parametros = { vista?: string; fecha?: string; mes?: string; semana?: string };

export default async function AsistenciaPage({ searchParams }: { searchParams: Promise<Parametros> }) {
  const user = await requireModulo("asistencia");
  const sp = await searchParams;
  const { data: propio } = await admin().from("colaboradores").select("id").eq("perfil_id", user.id).maybeSingle();

  // El colaborador solo ve lo suyo
  if (!puede(user.rol, "asistencia_general")) {
    return (
      <>
        <PageHeader titulo="Mi asistencia" descripcion="Registra tu entrada y salida del día." />
        {propio ? <MiAsistencia colaboradorId={propio.id} /> : <div className="card card-pad"><Vacio texto="Tu cuenta existe, pero aún no tiene ficha de colaborador. El administrador debe registrarte en Colaboradores y elegir tu usuario en «Usuario asignado»; después podrás marcar entrada y salida." /></div>}
      </>
    );
  }

  // Un enlace antiguo con ?fecha= sigue abriendo la vista del día
  const vista = sp.vista === "dia" || (!sp.vista && sp.fecha) ? "dia" : "semana";
  const tab = (v: string, texto: string) => (
    <Link className={`btn ${vista === v ? "btn-primary" : ""}`} aria-current={vista === v ? "page" : undefined} href={`/asistencia?vista=${v}`}>{texto}</Link>
  );
  const tolerancia = await toleranciaActual();

  return (
    <>
      <PageHeader titulo="Control de asistencia" descripcion="Clasificación semanal, vista del día y correcciones auditadas.">
        {tab("semana", "Semana")}
        {tab("dia", "Día")}
        {puede(user.rol, "gestion_asistencia") && <RegistrarAusencia />}
      </PageHeader>

      {tolerancia === null && (
        <p role="alert" className="rounded-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">La tolerancia de tardanza aún no está configurada (Configuración): las entradas se registran sin evaluar puntualidad.</p>
      )}

      {propio && <MiAsistencia colaboradorId={propio.id} />}

      {vista === "semana" ? <Semanal user={user} sp={sp} /> : <Diaria user={user} sp={sp} tolerancia={tolerancia} />}
    </>
  );
}

const editorDe = (user: SessionUser): Editor => ({ nombre: user.nombre, rol: user.rol === "administrador" ? "administrador" : "supervisor", hoy: hoyLima() });

async function Semanal({ user, sp }: { user: SessionUser; sp: Parametros }) {
  const hoy = hoyLima();
  const mesMaximo = mesLima();
  const mes = esMes(sp.mes) && sp.mes <= mesMaximo ? sp.mes : mesMaximo;
  const semanas = semanasDelMes(mes);
  // Por defecto, la semana de hoy (o la primera si es otro mes)
  const deHoy = semanas.findIndex((s) => s.includes(hoy));
  const pedida = Number(sp.semana);
  const semanaInicial = Number.isInteger(pedida) && pedida >= 1 ? Math.min(pedida, semanas.length) - 1 : Math.max(0, deHoy);

  const datos = await asistenciaPeriodo(semanas[0][0], semanas[semanas.length - 1][6]);
  const filas: FilaSemanal[] = datos.map((c) => ({
    id: c.id,
    nombre: nombreCompleto(c),
    busqueda: `${c.nombres} ${c.apellidos} ${c.dni}`,
    dni: c.dni,
    cargo: c.cargo,
    area: c.area,
    propio: c.perfil_id === user.id,
    fechaIngreso: c.fecha_ingreso,
    dias: c.dias,
  }));

  return <VistaSemanal key={mes} filas={filas} semanas={semanas} mes={mes} mesMaximo={mesMaximo} semanaInicial={semanaInicial} nombreDelMes={nombreMes(mes)} editor={editorDe(user)} />;
}

async function Diaria({ user, sp, tolerancia }: { user: SessionUser; sp: Parametros; tolerancia: number | null }) {
  const hoy = hoyLima();
  const fecha = esFecha(sp.fecha) ? sp.fecha : hoy;
  const ahoraMin = minutosDelDiaLima();
  const datos = (await asistenciaPeriodo(fecha, fecha)).filter((c) => fecha >= c.fecha_ingreso);
  // El origen (web / manual) no forma parte de la clasificación
  const { data: origenes } = await admin().from("asistencias").select("colaborador_id,origen").eq("fecha", fecha);
  const origen = new Map((origenes ?? []).map((o) => [o.colaborador_id as string, o.origen as string]));

  const filas: FilaDiaria[] = datos.map((c) => {
    const d = c.dias[0] ?? null;
    const h = horarioDelDia(c.versiones, fecha);
    const tiene = (e: string) => !!d?.estados.includes(e as never);
    let etiqueta = "—";
    let tono: FilaDiaria["tono"];
    if (d && d.minutosTardanza > 0) [etiqueta, tono] = ["Tarde", "warn"];
    else if (d?.entrada) [etiqueta, tono] = ["Presente", "ok"];
    else if (tiene("permiso")) [etiqueta, tono] = ["Permiso", "info"];
    else if (tiene("vacaciones")) [etiqueta, tono] = ["Vacaciones", "info"];
    else if (tiene("justificacion")) [etiqueta, tono] = ["Justificado", "primary"];
    else if (d?.falta) [etiqueta, tono] = ["Falta", "bad"];
    else if (tiene("descanso")) etiqueta = "Descanso";
    else if (h.estado === "pendiente") etiqueta = "Horario pendiente";
    else if (fecha === hoy && h.estado === "laborable") {
      [etiqueta, tono] = ahoraMin <= horaAMinutos(h.entrada) + (tolerancia ?? 0) ? ["Pendiente", undefined] : ["Ausente", "bad"];
    }
    return {
      id: c.id,
      nombre: nombreCompleto(c),
      busqueda: `${c.nombres} ${c.apellidos} ${c.dni}`,
      cargo: c.cargo,
      propio: c.perfil_id === user.id,
      horario: h.estado === "pendiente" ? PENDIENTE : textoHorario(h),
      sinHorario: h.estado === "pendiente",
      dia: d,
      origen: origen.get(c.id) ?? null,
      etiqueta,
      tono,
    };
  });
  const cuantos = (...e: string[]) => filas.filter((f) => e.includes(f.etiqueta)).length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard titulo="Presentes" valor={String(filas.filter((f) => f.dia?.entrada).length)} icono={UserCheck} tono="ok" detalle={`de ${datos.filter((c) => horarioDelDia(c.versiones, fecha).estado === "laborable").length} programados`} />
        <StatCard titulo="Tardanzas" valor={String(cuantos("Tarde"))} icono={Clock} tono="warn" />
        <StatCard titulo="Ausentes / faltas" valor={String(cuantos("Ausente", "Falta"))} icono={UserX} tono="bad" />
        <StatCard titulo="Permisos / descansos" valor={String(cuantos("Permiso", "Vacaciones", "Justificado", "Descanso"))} icono={UserMinus} tono="accent" />
      </div>

      <Seccion
        titulo={`Asistencia del ${fmtFecha(fecha)}`}
        sinPadding
        acciones={
          <form className="flex items-center gap-2">
            <input type="hidden" name="vista" value="dia" />
            <input type="date" name="fecha" defaultValue={fecha} className="input" style={{ width: 160 }} aria-label="Fecha" />
            <button className="btn">Ver</button>
          </form>
        }
      >
        {filas.length === 0 ? <Vacio texto="No hay colaboradores activos para esta fecha." /> : <VistaDiaria key={fecha} filas={filas} fecha={fecha} editor={editorDe(user)} />}
      </Seccion>

      {puede(user.rol, "gestion_asistencia") && <AusenciasRecientes />}
    </>
  );
}

async function RegistrarAusencia() {
  const hoy = hoyLima();
  const { data } = await admin().from("colaboradores").select("id,nombres,apellidos").eq("estado_laboral", "activo").order("apellidos");
  return (
    <DialogButton variante="" label={<><CalendarPlus size={16} /> Descanso / vacaciones</>} title="Registrar descanso, vacaciones o justificación">
      <ActionForm action={registrarAusenciaAction} submitLabel="Registrar">
        <Campo etiqueta="Colaborador">
          <select name="colaborador_id" required className="input">
            <option value="">Selecciona…</option>
            {(data ?? []).map((c) => <option key={c.id} value={c.id}>{nombreCompleto(c)}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Tipo">
          <select name="tipo" className="input" defaultValue="descanso">
            <option value="descanso">Descanso</option><option value="vacaciones">Vacaciones</option><option value="justificacion">Justificación</option>
          </select>
        </Campo>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Desde"><input name="fecha_inicio" type="date" required defaultValue={hoy} className="input" /></Campo>
          <Campo etiqueta="Hasta"><input name="fecha_fin" type="date" defaultValue={hoy} className="input" /></Campo>
        </div>
        <Campo etiqueta="Motivo"><textarea name="motivo" rows={2} maxLength={300} className="input" /></Campo>
      </ActionForm>
    </DialogButton>
  );
}

async function AusenciasRecientes() {
  const { data } = await admin().from("ausencias").select("id,tipo,fecha_inicio,fecha_fin,motivo,colaborador:colaboradores(nombres,apellidos)").order("creado_en", { ascending: false }).limit(10);
  return (
    <Seccion titulo="Descansos, vacaciones y permisos aprobados" sinPadding>
      {(data ?? []).length === 0 ? <Vacio texto="Sin registros." /> : (
        <table className="tbl">
          <thead><tr><th>Colaborador</th><th>Tipo</th><th>Periodo</th><th>Motivo</th></tr></thead>
          <tbody>
            {(data ?? []).map((r) => {
              const col = r.colaborador as unknown as { nombres: string; apellidos: string } | null;
              return (
                <tr key={r.id}>
                  <td>{col ? nombreCompleto(col) : "—"}</td>
                  <td className="capitalize">{r.tipo}</td>
                  <td>{fmtFecha(r.fecha_inicio)}{r.fecha_fin !== r.fecha_inicio && ` – ${fmtFecha(r.fecha_fin)}`}</td>
                  <td className="text-muted">{r.motivo ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Seccion>
  );
}
