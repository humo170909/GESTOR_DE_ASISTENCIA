import Link from "next/link";
import { Insignia, PageHeader, Seccion, Vacio } from "@/components/ui";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { nombreCompleto } from "@/lib/texto";
import { fmtFechaHora } from "@/lib/time";

export const metadata = { title: "Auditoría — KRD" };

const POR_PAGINA = 50;
type Fila = { id: number; accion: string; entidad: string | null; entidad_id: string | null; detalle: Record<string, unknown> | null; anterior: unknown; nuevo: unknown; motivo: string | null; ip: string | null; creado_en: string; usuario: { nombre: string; usuario: string } | null; usuario_rol?: string | null; colaborador_id?: string | null };
const COLUMNAS = "id,accion,entidad,entidad_id,detalle,anterior,nuevo,motivo,ip,creado_en,usuario:perfiles(nombre,usuario)";

export default async function AuditoriaPage({ searchParams }: { searchParams: Promise<{ p?: string; accion?: string }> }) {
  await requireModulo("auditoria");
  const sp = await searchParams;
  const pagina = Math.max(1, Math.floor(Number(sp.p) || 1));
  const accion = /^[a-z_]{2,40}$/.test(sp.accion ?? "") ? sp.accion : undefined;

  // usuario_rol y colaborador_id existen desde la migración 009; sin ella se muestra el resto igualmente
  const consultar = (columnas: string) => {
    const q = admin().from("auditoria").select(columnas).order("id", { ascending: false })
      .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA); // pide una fila extra para saber si hay más
    return accion ? q.eq("accion", accion) : q;
  };
  let res = await consultar(`${COLUMNAS},usuario_rol,colaborador_id`);
  if (res.error?.code === "42703") res = await consultar(COLUMNAS);
  if (res.error) throw new Error(res.error.message);
  const filas = (res.data ?? []) as unknown as Fila[];
  const ids = [...new Set(filas.map((f) => f.colaborador_id).filter((x): x is string => !!x))];
  const { data: cData } = ids.length ? await admin().from("colaboradores").select("id,nombres,apellidos").in("id", ids) : { data: [] };
  const colaboradores = new Map((cData ?? []).map((c) => [c.id as string, nombreCompleto(c)]));
  const hayMas = filas.length > POR_PAGINA;
  const visibles = filas.slice(0, POR_PAGINA);
  const href = (p: number) => `/auditoria?p=${p}${accion ? `&accion=${accion}` : ""}`;

  const tono = (a: string) => (a.includes("fallido") ? "bad" : a === "login" || a === "logout" ? "info" : a === "eliminar" || a.startsWith("anular") || a.startsWith("reabrir") ? "warn" : "primary");

  return (
    <>
      <PageHeader titulo="Auditoría y seguridad" descripcion="Registro de accesos y operaciones sensibles.">
        <form className="flex flex-wrap items-center gap-2">
          <input name="accion" defaultValue={accion} placeholder="Filtrar acción (ej. login_fallido)" className="input" style={{ width: 240 }} />
          <button className="btn">Filtrar</button>
        </form>
      </PageHeader>
      <Seccion titulo={`Página ${pagina}`} sinPadding>
        {visibles.length === 0 ? <Vacio texto="No hay registros." /> : (
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Usuario</th><th>Rol</th><th>Acción</th><th>Colaborador afectado</th><th>Entidad</th><th>Motivo</th><th>Detalle / cambios</th><th>IP</th></tr></thead>
            <tbody>
              {visibles.map((f) => (
                <tr key={f.id}>
                  <td className="whitespace-nowrap">{fmtFechaHora(f.creado_en)}</td>
                  <td>{f.usuario ? `${f.usuario.nombre} (${f.usuario.usuario})` : <span className="text-muted">{f.entidad === "login" ? f.entidad_id : "—"}</span>}</td>
                  <td className="capitalize">{f.usuario_rol ?? "—"}</td>
                  <td><Insignia tono={tono(f.accion)}>{f.accion}</Insignia></td>
                  <td>{(f.colaborador_id && colaboradores.get(f.colaborador_id)) ?? "—"}</td>
                  <td>{f.entidad ?? "—"}{f.entidad_id && f.entidad !== "login" && <span className="block font-mono text-[10px] text-muted">{f.entidad_id.slice(0, 8)}</span>}</td>
                  <td className="max-w-[220px]">{f.motivo ?? <span className="text-muted">—</span>}</td>
                  <td className="max-w-[360px] font-mono text-[11px]">
                    {f.anterior || f.nuevo ? (
                      <details>
                        <summary className="cursor-pointer font-sans text-[12px] font-semibold text-primary">Ver valor anterior / nuevo</summary>
                        <p className="mt-1 text-muted">Anterior:</p>
                        <pre className="whitespace-pre-wrap break-all">{f.anterior ? JSON.stringify(f.anterior, null, 1) : "—"}</pre>
                        <p className="mt-1 text-muted">Nuevo:</p>
                        <pre className="whitespace-pre-wrap break-all">{f.nuevo ? JSON.stringify(f.nuevo, null, 1) : "—"}</pre>
                      </details>
                    ) : (
                      <span className="block truncate text-muted" title={f.detalle ? JSON.stringify(f.detalle) : undefined}>{f.detalle ? JSON.stringify(f.detalle) : "—"}</span>
                    )}
                  </td>
                  <td className="font-mono text-[11px]">{f.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Seccion>
      <div className="flex justify-between">
        {pagina > 1 ? <Link className="btn" href={href(pagina - 1)}>← Anterior</Link> : <span />}
        {hayMas && <Link className="btn" href={href(pagina + 1)}>Siguiente →</Link>}
      </div>
    </>
  );
}
