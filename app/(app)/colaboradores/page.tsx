import { Pencil, UserPlus } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Paginador, Seccion, Vacio } from "@/components/ui";
import { guardarColaboradorAction } from "@/features/rrhh/actions";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, hoyLima } from "@/lib/time";
import Link from "next/link";
import { PENDIENTE, textoDias, versionEfectiva, type VersionHorario } from "@/lib/horarios";
import type { Colaborador } from "@/types";

export const metadata = { title: "Colaboradores — KRD" };

type Fila = Colaborador & { perfil: { usuario: string } | null };
type PerfilLibre = { id: string; usuario: string; nombre: string; rol?: string };

function FormColaborador({
  c,
  perfiles,
}: {
  c?: Fila;
  perfiles: PerfilLibre[];
}) {
  return (
    <ActionForm action={guardarColaboradorAction} submitLabel={c ? "Guardar cambios" : "Registrar colaborador"} reset={!c}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo etiqueta="Nombres"><input name="nombres" required defaultValue={c?.nombres} className="input" maxLength={80} /></Campo>
        <Campo etiqueta="Apellidos"><input name="apellidos" required defaultValue={c?.apellidos} className="input" maxLength={80} /></Campo>
        <Campo etiqueta="DNI"><input name="dni" required defaultValue={c?.dni} className="input" inputMode="numeric" pattern="\d{8}" maxLength={8} /></Campo>
        <Campo etiqueta="Fecha de ingreso"><input name="fecha_ingreso" type="date" required defaultValue={c?.fecha_ingreso ?? hoyLima()} className="input" /></Campo>
        <Campo etiqueta="Cargo"><input name="cargo" required defaultValue={c?.cargo} className="input" maxLength={80} /></Campo>
        <Campo etiqueta="Área"><input name="area" required defaultValue={c?.area} className="input" maxLength={80} /></Campo>
        <Campo etiqueta="Estado laboral">
          <select name="estado_laboral" defaultValue={c?.estado_laboral ?? "activo"} className="input">
            <option value="activo">Activo</option>
            <option value="suspendido">Suspendido</option>
            <option value="cesado">Cesado</option>
          </select>
        </Campo>
      </div>
      <Campo etiqueta="Usuario asignado" ayuda="Cuenta con la que ingresa al sistema (opcional).">
        <select name="perfil_id" defaultValue={c?.perfil_id ?? ""} className="input">
          <option value="">Sin usuario</option>
          {perfiles.map((p) => <option key={p.id} value={p.id}>{p.nombre} ({p.usuario})</option>)}
        </select>
      </Campo>
    </ActionForm>
  );
}

export default async function ColaboradoresPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await requireModulo("colaboradores");
  const esAdmin = user.rol === "administrador";
  const POR_PAGINA = 25;
  const pagina = Math.max(1, Math.min(500, Math.floor(Number((await searchParams).p) || 1)));

  const [{ data: cData, count: total }, { data: pData }, { data: enlazados }] = await Promise.all([
    admin()
      .from("colaboradores")
      .select("*, perfil:perfiles(usuario)", { count: "exact" })
      .order("apellidos")
      .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1),
    admin().from("perfiles").select("id,usuario,nombre,rol").eq("activo", true).order("nombre"),
    admin().from("colaboradores").select("perfil_id").not("perfil_id", "is", null), // todas las cuentas ya enlazadas (no solo las de esta página)
  ]);
  const colaboradores = (cData ?? []) as unknown as Fila[];
  const idsPagina = colaboradores.map((c) => c.id);
  const { data: vData } = idsPagina.length ? await admin().from("horarios_colaborador").select("*").in("colaborador_id", idsPagina) : { data: [] };
  const versiones = (vData ?? []) as VersionHorario[];
  const ocupados = new Set((enlazados ?? []).map((c) => c.perfil_id as string));
  // Cuentas de personal (supervisor / colaborador) que aún no tienen ficha: sin ella no hay asistencia ni horario
  const sinFicha = ((pData ?? []) as PerfilLibre[]).filter((p) => (p.rol === "colaborador" || p.rol === "supervisor") && !ocupados.has(p.id));

  return (
    <>
      <PageHeader titulo="Colaboradores" descripcion="Registro del personal. Su horario se configura en Horarios y la asistencia se marca en la plataforma.">
        {esAdmin && (
          <DialogButton label={<><UserPlus size={16} /> Nuevo colaborador</>} title="Nuevo colaborador">
            <FormColaborador perfiles={((pData ?? []) as PerfilLibre[]).filter((p) => !ocupados.has(p.id))} />
          </DialogButton>
        )}
      </PageHeader>

      {esAdmin && sinFicha.length > 0 && (
        <div role="status" className="rounded-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">
          <b>{sinFicha.length} usuario(s) todavía no tienen ficha de colaborador</b> y por eso no pueden marcar asistencia ni tener horario:{" "}
          {sinFicha.map((p) => `${p.nombre} (${p.usuario})`).join(", ")}. Usa <b>Nuevo colaborador</b> y elige su cuenta en «Usuario asignado».
        </div>
      )}

      <Seccion titulo={`${total ?? colaboradores.length} colaborador(es)`} sinPadding>
        {colaboradores.length === 0 ? (
          <Vacio texto="Aún no hay colaboradores registrados." />
        ) : (
          <table className="tbl">
            <thead>
              <tr><th>Colaborador</th><th>DNI</th><th>Cargo / Área</th><th>Horario</th><th>Ingreso</th><th>Estado</th><th>Usuario</th>{esAdmin && <th><span className="sr-only">Acciones</span></th>}</tr>
            </thead>
            <tbody>
              {colaboradores.map((c) => (
                <tr key={c.id}>
                  <td className="font-semibold">{c.apellidos}, {c.nombres}</td>
                  <td className="font-mono text-[12px]">{c.dni}</td>
                  <td>{c.cargo}<br /><span className="text-[12px] text-muted">{c.area}</span></td>
                  <td>{(() => {
                    const v = versionEfectiva(versiones.filter((x) => x.colaborador_id === c.id && !x.solo_fecha), hoyLima());
                    return v && !v.es_descanso ? <>{v.hora_entrada?.slice(0, 5)}–{v.hora_salida?.slice(0, 5)}<span className="block text-[11px] text-muted">{textoDias(v.dias_laborables)}</span></> : <Link href="/horarios" className="text-[12px] text-warn underline">{PENDIENTE}</Link>;
                  })()}</td>
                  <td>{fmtFecha(c.fecha_ingreso)}</td>
                  <td><Insignia tono={c.estado_laboral === "activo" ? "ok" : c.estado_laboral === "suspendido" ? "warn" : "bad"}>{c.estado_laboral}</Insignia></td>
                  <td>{c.perfil?.usuario ?? <span className="text-muted">—</span>}</td>
                  {esAdmin && (
                    <td>
                      <div className="flex justify-end gap-1.5">
                        <DialogButton small variante="" label={<Pencil size={14} />} title="Editar colaborador">
                          <FormColaborador
                            c={c}
                            perfiles={((pData ?? []) as PerfilLibre[]).filter((p) => !ocupados.has(p.id) || p.id === c.perfil_id)}
                          />
                        </DialogButton>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Paginador pagina={pagina} total={total ?? 0} porPagina={POR_PAGINA} href={(p) => `/colaboradores?p=${p}`} />
      </Seccion>
    </>
  );
}
