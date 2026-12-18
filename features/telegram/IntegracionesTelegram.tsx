import { AlertTriangle, Bot, CheckCircle2, Plug, Search } from "lucide-react";
import { ActionForm } from "@/components/ui/ActionForm";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Campo, Insignia, Seccion } from "@/components/ui";
import { cifradoDisponible, vistaBots, type VistaBot } from "@/lib/telegram/bots";
import { fmtFechaHora } from "@/lib/time";
import { detectarChatsAction, guardarBotAction, probarBotAction } from "./actions";

function Estado({ b }: { b: VistaBot }) {
  if (!b.tokenEnmascarado) return <Insignia>Sin configurar</Insignia>;
  if (!b.activo) return <Insignia tono="warn">Inactivo</Insignia>;
  if (b.estado === "conectado") return <Insignia tono="ok"><CheckCircle2 size={12} /> Conectado</Insignia>;
  if (b.estado === "error") return <Insignia tono="bad"><AlertTriangle size={12} /> Error</Insignia>;
  return <Insignia tono="info">Sin probar</Insignia>;
}

function Tarjeta({ b, cifrado }: { b: VistaBot; cifrado: boolean }) {
  const configurado = !!b.tokenEnmascarado;
  return (
    <div className="card card-pad grid gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-base font-bold"><Bot size={18} className="text-primary" /> Bot {b.slot}{configurado && <span className="font-normal text-muted">· {b.nombre}</span>}</h4>
        <div className="flex items-center gap-1.5">
          {b.username && <span className="text-[12px] text-muted">@{b.username}</span>}
          <Estado b={b} />
        </div>
      </header>

      {b.estado === "error" && b.error && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-[12px] text-bad">{b.error}</p>}
      {b.probadoEn && <p className="text-[11px] text-muted">Última prueba: {fmtFechaHora(b.probadoEn)}</p>}

      <ActionForm key={b.tokenEnmascarado ?? "nuevo"} action={guardarBotAction} submitLabel={configurado ? "Actualizar" : "Guardar"} reset={false}>
        <input type="hidden" name="slot" value={b.slot} />
        <Campo etiqueta="Nombre de la integración">
          <input name="nombre" required minLength={2} maxLength={40} defaultValue={b.nombre} className="input" disabled={!cifrado} />
        </Campo>
        <Campo
          etiqueta="Token API"
          ayuda={configurado ? `Guardado y cifrado: ${b.tokenEnmascarado}. Déjalo vacío para conservarlo.` : "Se obtiene con @BotFather. Se guardará cifrado y no se volverá a mostrar completo."}
        >
          <PasswordInput name="token" autoComplete="off" required={!configurado} />
        </Campo>
        <Campo etiqueta="Chat ID" ayuda="Tu chat o grupo que recibirá los avisos. Usa «Detectar Chat ID» después de escribirle /start al bot.">
          <input name="chat_id" inputMode="numeric" defaultValue={b.chatId} className="input" disabled={!cifrado} />
        </Campo>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" name="activo" defaultChecked={b.activo} disabled={!cifrado} /> Integración activa (recibe los avisos)
        </label>
      </ActionForm>

      {configurado && (
        <div className="grid gap-3 border-t border-line pt-4">
          <ActionForm action={probarBotAction} sinBoton className="">
            <input type="hidden" name="slot" value={b.slot} />
            <button className="btn btn-sm"><Plug size={14} /> Probar conexión</button>
          </ActionForm>
          <ActionForm action={detectarChatsAction} sinBoton className="">
            <input type="hidden" name="slot" value={b.slot} />
            <button className="btn btn-sm"><Search size={14} /> Detectar Chat ID</button>
          </ActionForm>
        </div>
      )}
    </div>
  );
}

/** Dos integraciones independientes; ambas reciben los mismos avisos. Solo para el administrador (la página y las acciones lo exigen). */
export async function IntegracionesTelegram() {
  const [bots, cifrado] = [await vistaBots(), cifradoDisponible()];
  return (
    <Seccion
      titulo="Integraciones de Telegram"
      descripcion="Dos bots independientes reciben los MISMOS avisos de: entrada y salida de colaboradores, entrada y salida de la supervisora, y registro diario de ingresos y gastos. Los tokens se guardan cifrados y nunca se vuelven a mostrar completos."
    >
      {!cifrado && (
        <p role="alert" className="mb-4 rounded-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">
          <b>Falta la clave de cifrado.</b> Define la variable de entorno <code>TELEGRAM_ENCRYPTION_KEY</code> (32 bytes en hexadecimal) en el servidor y reinícialo. Hasta entonces no se pueden guardar ni usar bots.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        {bots.map((b) => <Tarjeta key={b.slot} b={b} cifrado={cifrado} />)}
      </div>
    </Seccion>
  );
}
