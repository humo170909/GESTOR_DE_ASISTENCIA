-- ============================================================================
-- MIGRACIÓN 005 — La asistencia se registra SOLO en la plataforma (Telegram = avisos al administrador)
-- ADITIVA e IDEMPOTENTE. No elimina tablas ni datos.
--
-- Qué cambia: la justificación de tardanza ya no admite el camino "sin usuario" (p_actor nulo) que
-- existía únicamente para el bot. Ahora SIEMPRE exige un usuario autenticado y verifica su rol/propiedad.
-- ============================================================================

create or replace function registrar_justificacion(
  p_actor uuid, p_colaborador uuid, p_asistencia uuid, p_motivo text, p_origen text default 'web', p_ip text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a perfiles; c colaboradores; s asistencias; j justificaciones_tardanza; org text; jid uuid;
begin
  a := _actor(p_actor);   -- lanza "Usuario no autorizado" si no existe o está inactivo (también si p_actor es nulo)
  select * into s from asistencias where id = p_asistencia;
  if not found or s.colaborador_id <> p_colaborador then raise exception 'Registro de asistencia no encontrado'; end if;
  if s.minutos_tardanza <= 0 or s.hora_programada_entrada is null then raise exception 'La asistencia no registra tardanza'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indique el motivo de la tardanza (mínimo 5 caracteres)'; end if;
  if char_length(btrim(p_motivo)) > 500 then raise exception 'El motivo no puede superar 500 caracteres'; end if;
  if exists (select 1 from justificaciones_tardanza where asistencia_id = p_asistencia) then
    raise exception 'La tardanza ya tiene una justificación registrada';
  end if;
  select * into c from colaboradores where id = p_colaborador;

  if c.perfil_id = a.id then org := 'colaborador';
  elsif a.rol = 'administrador' then org := 'administrador';
  elsif a.rol = 'supervisor' then org := 'supervisor';
  else raise exception 'Solo puede justificar sus propias tardanzas';
  end if;

  insert into justificaciones_tardanza (asistencia_id, colaborador_id, fecha, hora_programada, hora_real,
                                        minutos_tardanza, motivo, registrado_por, origen)
  values (p_asistencia, p_colaborador, s.fecha, s.hora_programada_entrada, s.entrada, s.minutos_tardanza,
          btrim(p_motivo), a.id, org)
  returning id into jid;
  select * into j from justificaciones_tardanza where id = jid;
  perform _auditar(a.id, 'registrar_justificacion', 'justificaciones_tardanza', jid::text, null, to_jsonb(j), null, p_ip);
  return jid;
end $$;

revoke all on function registrar_justificacion(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;

-- Tablas que ya NO usa la aplicación (quedan sin tocar; candidatas a una limpieza futura con aprobación):
--   telegram_vinculos, telegram_logs, telegram_estado, y las columnas colaboradores.telegram_id / telegram_usuario.
