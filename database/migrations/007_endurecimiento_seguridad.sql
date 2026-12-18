-- ============================================================================
-- MIGRACIÓN 007 — Endurecimiento de seguridad y rendimiento (AUDITORÍA)
-- ADITIVA e IDEMPOTENTE. No elimina tablas ni datos. Ejecutar en Supabase > SQL Editor.
--
-- Qué hace y qué consecuencias tiene:
--  1) Limitador de uso (tabla limites_uso + funciones): base del bloqueo progresivo de inicio de sesión y del
--     rate limiting compartido entre instancias. Sin esta migración la aplicación usa un respaldo menos preciso.
--  2) Auditoría INMUTABLE: nadie (ni la clave de servicio) puede modificar ni borrar eventos de auditoría.
--     Única excepción: el campo usuario_id puede pasar a NULL (así se pueden eliminar cuentas sin romper el historial).
--     Consecuencia: ya no se pueden depurar filas de auditoría; solo agregar.
--  3) search_path seguro (public, pg_temp) en TODAS las funciones SECURITY DEFINER (evita que una tabla temporal
--     suplante a perfiles/colaboradores). Sin efecto funcional.
--  4) Índices para las consultas más frecuentes (asistencia, permisos, auditoría, justificaciones).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Limitador de uso / bloqueo progresivo
-- ----------------------------------------------------------------------------
create table if not exists limites_uso (
  clave            text primary key check (char_length(clave) <= 200),
  contador         int  not null default 0,
  ventana_inicio   timestamptz not null default now(),
  bloqueado_hasta  timestamptz
);
alter table limites_uso enable row level security;           -- sin políticas: solo la service role
revoke all on limites_uso from anon, authenticated;

-- Rate limiting por ventana fija: cuenta CADA llamada. permitido=false cuando se supera p_max.
create or replace function consumir_limite(p_clave text, p_max int, p_ventana_seg int)
returns table(permitido boolean, restantes int, reintentar_seg int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare r limites_uso;
begin
  if p_max < 1 or p_ventana_seg < 1 or p_clave is null or char_length(p_clave) > 200 then
    raise exception 'Parámetros de límite no válidos';
  end if;
  insert into limites_uso as l (clave, contador, ventana_inicio) values (p_clave, 1, now())
  on conflict (clave) do update set
    contador       = case when l.ventana_inicio + make_interval(secs => p_ventana_seg) <= now() then 1 else l.contador + 1 end,
    ventana_inicio = case when l.ventana_inicio + make_interval(secs => p_ventana_seg) <= now() then now() else l.ventana_inicio end
  returning l.* into r;
  permitido := r.contador <= p_max;
  restantes := greatest(0, p_max - r.contador);
  reintentar_seg := case when r.contador <= p_max then 0
                         else greatest(1, ceil(extract(epoch from (r.ventana_inicio + make_interval(secs => p_ventana_seg) - now())))::int) end;
  return next;
end $$;

-- Segundos de bloqueo restantes (0 = libre)
create or replace function limite_bloqueo_restante(p_clave text) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select greatest(0, ceil(extract(epoch from (bloqueado_hasta - now())))::int)
                   from limites_uso where clave = p_clave), 0)
$$;

-- Registra un FALLO. Desde el umbral, bloquea con retardo progresivo: base, 2×base, 4×base… hasta el máximo.
-- Los fallos se olvidan pasada la ventana sin nuevos intentos. Devuelve los segundos de bloqueo vigentes.
create or replace function limite_registrar_fallo(p_clave text, p_umbral int, p_base_seg int, p_max_seg int, p_ventana_seg int)
returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare r limites_uso; seg int;
begin
  if p_umbral < 1 or p_base_seg < 1 or p_max_seg < p_base_seg or p_ventana_seg < 1 or p_clave is null or char_length(p_clave) > 200 then
    raise exception 'Parámetros de límite no válidos';
  end if;
  insert into limites_uso as l (clave, contador, ventana_inicio) values (p_clave, 1, now())
  on conflict (clave) do update set
    contador       = case when l.ventana_inicio + make_interval(secs => p_ventana_seg) <= now() and coalesce(l.bloqueado_hasta, now()) <= now() then 1 else l.contador + 1 end,
    ventana_inicio = case when l.ventana_inicio + make_interval(secs => p_ventana_seg) <= now() and coalesce(l.bloqueado_hasta, now()) <= now() then now() else l.ventana_inicio end
  returning l.* into r;
  if r.contador >= p_umbral then
    seg := least(p_max_seg::bigint, p_base_seg::bigint * (2 ^ least(r.contador - p_umbral, 20))::bigint)::int;
    update limites_uso set bloqueado_hasta = now() + make_interval(secs => seg) where clave = p_clave;
  else
    seg := 0;
  end if;
  -- Depuración oportunista de filas antiguas
  if random() < 0.02 then
    delete from limites_uso where ventana_inicio < now() - interval '2 days' and coalesce(bloqueado_hasta, now()) < now();
  end if;
  return seg;
end $$;

create or replace function limite_reiniciar(p_clave text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from limites_uso where clave = p_clave
$$;

revoke all on function consumir_limite(text, int, int) from public, anon, authenticated;
revoke all on function limite_bloqueo_restante(text) from public, anon, authenticated;
revoke all on function limite_registrar_fallo(text, int, int, int, int) from public, anon, authenticated;
revoke all on function limite_reiniciar(text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) Auditoría inmutable (solo se puede agregar)
-- ----------------------------------------------------------------------------
create or replace function auditoria_inmutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE'
     and old.usuario_id is not null and new.usuario_id is null
     and (to_jsonb(new) - 'usuario_id') = (to_jsonb(old) - 'usuario_id') then
    return new;   -- ON DELETE SET NULL de la cuenta (único cambio permitido)
  end if;
  raise exception 'La auditoría es inmutable: no se modifica ni se elimina.';
end $$;

drop trigger if exists auditoria_no_update on auditoria;
create trigger auditoria_no_update before update on auditoria for each row execute function auditoria_inmutable();
drop trigger if exists auditoria_no_delete on auditoria;
create trigger auditoria_no_delete before delete on auditoria for each row execute function auditoria_inmutable();

-- ----------------------------------------------------------------------------
-- 3) search_path seguro en todas las funciones SECURITY DEFINER del esquema public
-- ----------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname <> 'rls_auto_enable'
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.firma);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 4) Índices (las consultas filtran por estas columnas)
-- ----------------------------------------------------------------------------
create index if not exists auditoria_accion_idx          on auditoria (accion, creado_en desc);
create index if not exists ausencias_colab_fechas_idx    on ausencias (colaborador_id, fecha_inicio, fecha_fin);
create index if not exists ausencias_solicitud_idx       on ausencias (solicitud_id) where solicitud_id is not null;
create index if not exists asistencias_tardanzas_idx     on asistencias (fecha) where minutos_tardanza > 0;
create index if not exists solicitudes_permiso_estado_idx on solicitudes_permiso (estado, creado_en desc);
create index if not exists justificaciones_colab_idx     on justificaciones_tardanza (colaborador_id, fecha);
create index if not exists registros_supervisor_fecha_idx on registros_diarios (supervisor_id, fecha desc);
create index if not exists gastos_fecha_estado_idx       on gastos (fecha) where estado = 'activo';
