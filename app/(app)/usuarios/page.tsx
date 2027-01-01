import { KeyRound, Pencil, UserPlus } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { DialogButton } from "@/components/ui/DialogButton";
import { Campo, Insignia, PageHeader, Seccion } from "@/components/ui";
import {
  actualizarUsuarioAction,
  crearUsuarioAction,
  restablecerClaveUsuarioAction,
} from "@/features/usuarios/actions";
import { requireModulo } from "@/lib/auth/dal";
import { admin } from "@/lib/supabase/admin";
import { fmtFecha, hoyLima } from "@/lib/time";
import { ROL_LABEL, ROLES, type Rol } from "@/types";

export const metadata = { title: "Usuarios y permisos — KRD" };

type Perfil = { id: string; usuario: string; email: string; nombre: string; rol: Rol; activo: boolean; creado_en: string };

export default async function UsuariosPage() {
  const actual = await requireModulo("usuarios");
  const { data } = await admin().from("perfiles").select("*").order("creado_en");
  const perfiles = (data ?? []) as Perfil[];

  return (
    <>
      <PageHeader titulo="Usuarios y permisos" descripcion="Cuentas de acceso y roles. Los permisos se validan siempre en el servidor.">
        <DialogButton label={<><UserPlus size={16} /> Nuevo usuario</>} title="Nuevo usuario">
          <ActionForm action={crearUsuarioAction} submitLabel="Crear usuario">
            <Campo etiqueta="Nombre completo"><input name="nombre" required className="input" maxLength={100} /></Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Usuario"><input name="usuario" required className="input" pattern="[a-z0-9._-]{3,30}" /></Campo>
              <Campo etiqueta="Rol">
                <select name="rol" className="input" defaultValue="colaborador">
                  {ROLES.map((r) => <option key={r} value={r}>{ROL_LABEL[r]}</option>)}
                </select>
              </Campo>
            </div>
            <Campo etiqueta="Correo electrónico"><input name="email" type="email" required className="input" /></Campo>
            <Campo etiqueta="Contraseña inicial" ayuda="Mínimo 8 caracteres, con letras y números.">
              <input name="clave" type="password" required minLength={8} autoComplete="new-password" className="input" />
            </Campo>
          </ActionForm>
        </DialogButton>
      </PageHeader>

      <Seccion titulo={`${perfiles.length} usuario(s)`} sinPadding>
        <table className="tbl">
          <thead>
            <tr><th>Nombre</th><th>Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Alta</th><th><span className="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            {perfiles.map((p) => (
              <tr key={p.id}>
                <td className="font-semibold">{p.nombre}</td>
                <td className="font-mono text-[12px]">{p.usuario}</td>
                <td>{p.email}</td>
                <td><Insignia tono={p.rol === "administrador" ? "primary" : p.rol === "supervisor" ? "info" : undefined}>{ROL_LABEL[p.rol]}</Insignia></td>
                <td><Insignia tono={p.activo ? "ok" : "bad"}>{p.activo ? "Activo" : "Inactivo"}</Insignia></td>
                <td>{fmtFecha(hoyLima(new Date(p.creado_en)))}</td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    <DialogButton small variante="" label={<Pencil size={14} />} title={`Editar ${p.usuario}`}>
                      <ActionForm action={actualizarUsuarioAction} submitLabel="Guardar cambios" reset={false}>
                        <input type="hidden" name="id" value={p.id} />
                        <Campo etiqueta="Nombre"><input name="nombre" required defaultValue={p.nombre} className="input" /></Campo>
                        <Campo etiqueta="Rol">
                          <select name="rol" defaultValue={p.rol} className="input">
                            {ROLES.map((r) => <option key={r} value={r}>{ROL_LABEL[r]}</option>)}
                          </select>
                        </Campo>
                        <label className="flex items-center gap-2 text-[13px]">
                          <input type="checkbox" name="activo" defaultChecked={p.activo} disabled={p.id === actual.id} /> Cuenta activa
                          {p.id === actual.id && <input type="hidden" name="activo" value="on" />}
                        </label>
                      </ActionForm>
                    </DialogButton>
                    <DialogButton small variante="" label={<KeyRound size={14} />} title={`Nueva contraseña para ${p.usuario}`}>
                      <ActionForm action={restablecerClaveUsuarioAction} submitLabel="Cambiar contraseña">
                        <input type="hidden" name="id" value={p.id} />
                        <Campo etiqueta="Nueva contraseña" ayuda="Mínimo 8 caracteres, con letras y números.">
                          <input name="clave" type="password" required minLength={8} autoComplete="new-password" className="input" />
                        </Campo>
                      </ActionForm>
                    </DialogButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Seccion>
    </>
  );
}
