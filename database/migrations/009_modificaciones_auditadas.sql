-- ============================================================================
-- MIGRACIÓN 009 — Modificaciones de asistencia auditadas y auditoría reforzada
-- ADITIVA e IDEMPOTENTE. No elimina ni modifica datos ni tablas. Ejecutar en Supabase > SQL Editor
-- (proyecto que ya tenga las migraciones 002–008). Ejecutar ANTES de publicar la versión nueva de la aplicación.
--
-- Qué hace:
--  1) Auditoría: guarda el ROL del usuario y el COLABORADOR afectado en cada evento nuevo (los antiguos quedan igual).
--  2) Auditoría: además de UPDATE/DELETE (migración 007), bloquea TRUNCATE.
--  3) Quita la escritura directa con la sesión de un usuario (anon / authenticated): la aplicación escribe solo desde
--     el servidor, así nadie puede saltarse la auditoría llamando a la API de Supabase.
--  4) Las asistencias ya no se pueden borrar (solo corregir, con auditoría).
--  5) Función modificar_asistencia: valida permisos y motivo, guarda y audita en UNA sola transacción.
--
-- Reversión: drop function modificar_asistencia(uuid,uuid,date,jsonb,jsonb,text,text);
--            drop trigger asistencias_no_delete on asistencias;  (las columnas nuevas pueden quedarse)
-- ============================================================================

-- 1) Rol y colaborador en la auditoría ---------------------------------------
alter table auditoria add column if not exists usuario_rol    text;
alter table auditoria add column if not exists colaborador_id uuid;  -- sin clave foránea: el historial no depende de otras filas

create or replace function auditoria_completar() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v text;
begin
  -- El rol se toma de la cuenta en el servidor: quien escribe el evento no puede declararlo
  new.usuario_rol := (select rol::text from perfiles where id = new.usuario_id);
  v := coalesce(new.nuevo ->> 'colaborador_id', new.anterior ->> 'colaborador_id', new.detalle ->> 'colaborador_id');
  new.colaborador_id := case when v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v::uuid end;
  return new;
end $$;
drop trigger if exists auditoria_completar on auditoria;
create trigger auditoria_completar before insert on auditoria for each row execute function auditoria_completar();

-- 2) Tampoco se puede vaciar --------------------------------------------------
drop trigger if exists auditoria_no_truncate on auditoria;
create trigger auditoria_no_truncate before truncate on auditoria for each statement execute function auditoria_inmutable();

-- 3) Sin escritura directa desde la API pública -------------------------------
revoke insert, update, delete, truncate on auditoria, asistencias, ausencias, colaboradores, perfiles, configuracion, metas
  from anon, authenticated;

-- 4) Las asistencias no se borran ---------------------------------------------
drop trigger if exists asistencias_no_delete on asistencias;
create trigger asistencias_no_delete before delete on asistencias for each row execute function bloquear_borrado();

-- 5) Modificación atómica de asistencia ---------------------------------------
create or replace function modificar_asistencia(
  p_actor uuid, p_colaborador uuid, p_fecha date, p_datos jsonb, p_previo jsonb default null,
  p_motivo text default null, p_ip text default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  a perfiles; c colaboradores; ant asistencias; nuevo asistencias; existe boolean;
  v_estado text := p_datos ->> 'estado';
  v_entrada timestamptz := (p_datos ->> 'entrada')::timestamptz;
  v_salida timestamptz := (p_datos ->> 'salida')::timestamptz;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para modificar asistencias'; end if;
  select * into c from colaboradores where id = p_colaborador;
  if not found then raise exception 'Colaborador no encontrado'; end if;
  if p_fecha is null or p_fecha > _hoy() then raise exception 'No se puede registrar asistencia en una fecha futura'; end if;
  if p_fecha < c.fecha_ingreso then raise exception 'La fecha es anterior al ingreso del colaborador'; end if;
  if v_estado is null or v_estado not in ('presente','tarde','falta','justificado','permiso','descanso','vacaciones') then
    raise exception 'Estado de asistencia no válido';
  end if;
  if char_length(v_motivo) > 300 then raise exception 'El motivo no puede superar 300 caracteres'; end if;
  if v_salida is not null and (v_entrada is null or v_salida <= v_entrada) then
    raise exception 'La salida debe ser posterior a la entrada';
  end if;

  select * into ant from asistencias where colaborador_id = p_colaborador and fecha = p_fecha for update;
  existe := found;

  -- Lo que el usuario vio como "registro original" debe seguir siendo cierto
  if existe <> (p_previo is not null) or (existe and (
       ant.estado is distinct from (p_previo ->> 'estado')
       or ant.entrada is distinct from (p_previo ->> 'entrada')::timestamptz
       or ant.salida is distinct from (p_previo ->> 'salida')::timestamptz)) then
    raise exception 'El registro cambió mientras lo editabas. Vuelve a abrirlo';
  end if;

  if a.rol = 'supervisor' then
    if c.perfil_id = a.id then raise exception 'No puede modificar sus propios registros'; end if;
    if p_fecha < _hoy() - 7 then raise exception 'La supervisora solo modifica registros de los últimos 7 días'; end if;
    if v_estado not in ('presente','tarde','falta','justificado') then
      raise exception 'Los permisos, descansos y vacaciones los registra el administrador';
    end if;
    if existe and ant.estado in ('permiso','descanso','vacaciones') then
      raise exception 'Este registro solo lo puede modificar el administrador';
    end if;
  end if;

  if char_length(v_motivo) < 5 and (a.rol = 'supervisor' or existe) then
    raise exception 'Indique el motivo de la modificación (mínimo 5 caracteres)';
  end if;

  insert into asistencias as x (colaborador_id, fecha, hora_programada_entrada, hora_programada_salida, entrada, salida,
      minutos_tardanza, minutos_salida_anticipada, tolerancia_aplicada, evaluacion, estado, origen, observacion)
  values (p_colaborador, p_fecha, (p_datos ->> 'hora_programada_entrada')::time, (p_datos ->> 'hora_programada_salida')::time,
      v_entrada, v_salida,
      greatest(0, coalesce((p_datos ->> 'minutos_tardanza')::int, 0)),
      greatest(0, coalesce((p_datos ->> 'minutos_salida_anticipada')::int, 0)),
      (p_datos ->> 'tolerancia_aplicada')::int, p_datos ->> 'evaluacion', v_estado, 'manual',
      nullif(btrim(coalesce(p_datos ->> 'observacion', '')), ''))
  on conflict (colaborador_id, fecha) do update set
      hora_programada_entrada = excluded.hora_programada_entrada, hora_programada_salida = excluded.hora_programada_salida,
      entrada = excluded.entrada, salida = excluded.salida, minutos_tardanza = excluded.minutos_tardanza,
      minutos_salida_anticipada = excluded.minutos_salida_anticipada, tolerancia_aplicada = excluded.tolerancia_aplicada,
      evaluacion = excluded.evaluacion, estado = excluded.estado, origen = 'manual', observacion = excluded.observacion
  returning x.* into nuevo;

  perform _auditar(a.id, case when existe then 'modificar_asistencia' else 'registrar_asistencia_manual' end,
                   'asistencias', nuevo.id::text, case when existe then to_jsonb(ant) end, to_jsonb(nuevo), v_motivo, p_ip);
  return nuevo.id;
end $$;

revoke all on function modificar_asistencia(uuid,uuid,date,jsonb,jsonb,text,text) from public, anon, authenticated;
revoke all on function auditoria_completar() from public, anon, authenticated;
