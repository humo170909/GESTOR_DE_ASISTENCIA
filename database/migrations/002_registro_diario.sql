-- ============================================================================
-- MIGRACIÓN 002 — Registro diario de ingresos, gastos y cierre diario
-- ADITIVA e IDEMPOTENTE: no elimina ni vacía ninguna tabla. Se puede ejecutar varias veces.
-- Ejecutar en: Supabase > SQL Editor.
--
-- Principio de seguridad: TODA escritura financiera pasa por funciones SQL que
--   (1) identifican al actor y verifican su rol EN LA BASE DE DATOS,
--   (2) aplican las reglas de cierre/anulación/motivo, y
--   (3) escriben la auditoría con valor anterior y nuevo.
-- Las tablas no admiten INSERT/UPDATE/DELETE directos desde la clave anónima/autenticada.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Auditoría financiera: valor anterior / nuevo / motivo
-- ----------------------------------------------------------------------------
alter table auditoria add column if not exists anterior jsonb;
alter table auditoria add column if not exists nuevo    jsonb;
alter table auditoria add column if not exists motivo   text;

-- ----------------------------------------------------------------------------
-- Registro diario (ingresos por medio de pago). Un registro por supervisor y fecha.
-- ----------------------------------------------------------------------------
create table if not exists registros_diarios (
  id              uuid primary key default gen_random_uuid(),
  fecha           date not null,
  supervisor_id   uuid not null references perfiles(id),
  yape_tienda     numeric(12,2) not null default 0 check (yape_tienda  >= 0 and yape_tienda  <= 9999999),
  yape_virtual    numeric(12,2) not null default 0 check (yape_virtual >= 0 and yape_virtual <= 9999999),
  plin            numeric(12,2) not null default 0 check (plin         >= 0 and plin         <= 9999999),
  tarjeta         numeric(12,2) not null default 0 check (tarjeta      >= 0 and tarjeta      <= 9999999),
  efectivo        numeric(12,2) not null default 0 check (efectivo     >= 0 and efectivo     <= 9999999),
  total_ingresos  numeric(12,2) generated always as (yape_tienda + yape_virtual + plin + tarjeta + efectivo) stored,
  observaciones   text check (observaciones is null or char_length(observaciones) <= 500),
  estado          text not null default 'abierto' check (estado in ('abierto','cerrado','anulado')),
  creado_en       timestamptz not null default now(),      -- hora de registro
  actualizado_en  timestamptz not null default now(),
  cerrado_en      timestamptz,
  cerrado_por     uuid references perfiles(id),
  anulado_en      timestamptz,
  anulado_por     uuid references perfiles(id),
  anulado_motivo  text
);
-- Evita un segundo registro/cierre del mismo supervisor para la misma fecha (salvo que el administrador anule el anterior).
create unique index if not exists registros_diarios_unico_idx
  on registros_diarios (fecha, supervisor_id) where estado <> 'anulado';
create index if not exists registros_diarios_fecha_idx on registros_diarios (fecha);

-- ----------------------------------------------------------------------------
-- Gastos: se adapta la tabla existente (no se elimina)
-- ----------------------------------------------------------------------------
alter table gastos add column if not exists registro_id     uuid references registros_diarios(id);
alter table gastos add column if not exists observaciones   text check (observaciones is null or char_length(observaciones) <= 500);
alter table gastos add column if not exists comprobante_path text;   -- archivo adjunto en Storage (bucket privado "comprobantes")
alter table gastos add column if not exists estado          text not null default 'activo' check (estado in ('activo','anulado'));
alter table gastos add column if not exists actualizado_en  timestamptz not null default now();
alter table gastos add column if not exists anulado_en      timestamptz;
alter table gastos add column if not exists anulado_por     uuid references perfiles(id);
alter table gastos add column if not exists anulado_motivo  text;
create index if not exists gastos_registro_idx on gastos (registro_id);

-- ----------------------------------------------------------------------------
-- Los registros financieros NUNCA se borran (ni siquiera con la clave de servicio): solo se anulan.
-- ----------------------------------------------------------------------------
create or replace function bloquear_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'Los registros financieros no se eliminan; use la anulación con justificación.';
end $$;

drop trigger if exists registros_diarios_no_delete on registros_diarios;
create trigger registros_diarios_no_delete before delete on registros_diarios
  for each row execute function bloquear_borrado();
drop trigger if exists gastos_no_delete on gastos;
create trigger gastos_no_delete before delete on gastos
  for each row execute function bloquear_borrado();

-- ----------------------------------------------------------------------------
-- Helpers internos
-- ----------------------------------------------------------------------------
create or replace function _actor(p_actor uuid) returns perfiles
language plpgsql stable security definer set search_path = public as $$
declare a perfiles;
begin
  select * into a from perfiles where id = p_actor and activo;
  if not found then raise exception 'Usuario no autorizado'; end if;
  return a;
end $$;

create or replace function _auditar(
  p_usuario uuid, p_accion text, p_entidad text, p_id text,
  p_anterior jsonb, p_nuevo jsonb, p_motivo text, p_ip text
) returns void
language sql security definer set search_path = public as $$
  insert into auditoria (usuario_id, accion, entidad, entidad_id, anterior, nuevo, motivo, ip)
  values (p_usuario, p_accion, p_entidad, p_id, p_anterior, p_nuevo, nullif(btrim(p_motivo), ''), p_ip)
$$;

create or replace function _hoy() returns date
language sql stable as $$ select (now() at time zone 'America/Lima')::date $$;

-- ----------------------------------------------------------------------------
-- Guardar ingresos del día (crear o corregir)
-- ----------------------------------------------------------------------------
create or replace function guardar_ingresos(
  p_actor uuid, p_fecha date, p_supervisor uuid,
  p_yape_tienda numeric, p_yape_virtual numeric, p_plin numeric, p_tarjeta numeric, p_efectivo numeric,
  p_observaciones text, p_motivo text default null, p_ip text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a perfiles; destino perfiles; r registros_diarios; r2 registros_diarios; nid uuid;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para registrar ingresos'; end if;
  if p_fecha is null or p_fecha > _hoy() then raise exception 'La fecha no puede ser futura'; end if;
  if least(p_yape_tienda, p_yape_virtual, p_plin, p_tarjeta, p_efectivo) < 0 then
    raise exception 'Los importes no pueden ser negativos';
  end if;
  if greatest(p_yape_tienda, p_yape_virtual, p_plin, p_tarjeta, p_efectivo) > 9999999 then
    raise exception 'Algún importe excede el máximo permitido';
  end if;

  select * into destino from perfiles where id = p_supervisor and activo and rol in ('supervisor','administrador');
  if not found then raise exception 'Supervisor responsable no válido'; end if;

  if a.rol = 'supervisor' then
    if p_supervisor <> a.id then raise exception 'Solo puede registrar sus propios ingresos'; end if;
    if p_fecha < _hoy() - 1 then raise exception 'Solo puede registrar el día de hoy o el anterior'; end if;
  end if;

  select * into r from registros_diarios
   where fecha = p_fecha and supervisor_id = p_supervisor and estado <> 'anulado' for update;

  if found then
    if r.estado = 'cerrado' and a.rol <> 'administrador' then
      raise exception 'El registro está cerrado; solo el administrador puede modificarlo';
    end if;
    if a.rol = 'administrador' and coalesce(btrim(p_motivo), '') = '' then
      raise exception 'El administrador debe indicar el motivo de la modificación';
    end if;
    update registros_diarios set
      yape_tienda = p_yape_tienda, yape_virtual = p_yape_virtual, plin = p_plin,
      tarjeta = p_tarjeta, efectivo = p_efectivo, observaciones = nullif(btrim(p_observaciones), ''),
      actualizado_en = now()
    where id = r.id returning * into r2;
    perform _auditar(a.id, 'modificar_ingresos', 'registros_diarios', r.id::text, to_jsonb(r), to_jsonb(r2), p_motivo, p_ip);
    return r.id;
  end if;

  insert into registros_diarios (fecha, supervisor_id, yape_tienda, yape_virtual, plin, tarjeta, efectivo, observaciones)
  values (p_fecha, p_supervisor, p_yape_tienda, p_yape_virtual, p_plin, p_tarjeta, p_efectivo, nullif(btrim(p_observaciones), ''))
  returning id into nid;
  select * into r2 from registros_diarios where id = nid;
  perform _auditar(a.id, 'crear_ingresos', 'registros_diarios', nid::text, null, to_jsonb(r2), null, p_ip);
  return nid;
end $$;

-- ----------------------------------------------------------------------------
-- Registrar gasto (crea el registro del día si aún no existe)
-- ----------------------------------------------------------------------------
create or replace function registrar_gasto(
  p_actor uuid, p_fecha date, p_supervisor uuid,
  p_descripcion text, p_categoria text, p_importe numeric, p_responsable text, p_metodo text,
  p_observaciones text, p_comprobante text, p_comprobante_path text,
  p_motivo text default null, p_ip text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a perfiles; destino perfiles; r registros_diarios; rid uuid; gid uuid; g gastos;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para registrar gastos'; end if;
  if p_fecha is null or p_fecha > _hoy() then raise exception 'La fecha no puede ser futura'; end if;
  if p_importe is null or p_importe <= 0 or p_importe > 9999999 then raise exception 'El importe del gasto no es válido'; end if;
  if char_length(btrim(coalesce(p_descripcion, ''))) < 3 then raise exception 'Describe el gasto'; end if;
  if char_length(btrim(coalesce(p_responsable, ''))) < 2 then raise exception 'Indica el responsable'; end if;

  select * into destino from perfiles where id = p_supervisor and activo and rol in ('supervisor','administrador');
  if not found then raise exception 'Supervisor responsable no válido'; end if;

  if a.rol = 'supervisor' then
    if p_supervisor <> a.id then raise exception 'Solo puede registrar sus propios gastos'; end if;
    if p_fecha < _hoy() - 1 then raise exception 'Solo puede registrar el día de hoy o el anterior'; end if;
  end if;

  select * into r from registros_diarios
   where fecha = p_fecha and supervisor_id = p_supervisor and estado <> 'anulado' for update;
  if found then
    rid := r.id;
    if r.estado = 'cerrado' then
      if a.rol <> 'administrador' then raise exception 'El registro está cerrado; no se pueden agregar gastos'; end if;
      if coalesce(btrim(p_motivo), '') = '' then raise exception 'El administrador debe indicar el motivo para modificar un registro cerrado'; end if;
    end if;
  else
    insert into registros_diarios (fecha, supervisor_id) values (p_fecha, p_supervisor) returning id into rid;
    perform _auditar(a.id, 'crear_ingresos', 'registros_diarios', rid::text, null,
                     (select to_jsonb(x) from registros_diarios x where x.id = rid), 'Creado al registrar un gasto', p_ip);
  end if;

  insert into gastos (registro_id, fecha, descripcion, categoria, importe, responsable, metodo_pago,
                      observaciones, comprobante, comprobante_path, registrado_por)
  values (rid, p_fecha, btrim(p_descripcion), p_categoria, p_importe, btrim(p_responsable), p_metodo,
          nullif(btrim(p_observaciones), ''), nullif(btrim(p_comprobante), ''), p_comprobante_path, a.id)
  returning id into gid;
  select * into g from gastos where id = gid;
  perform _auditar(a.id, 'crear_gasto', 'gastos', gid::text, null, to_jsonb(g), p_motivo, p_ip);
  return gid;
end $$;

-- ----------------------------------------------------------------------------
-- Modificar / anular gasto (solo administrador, con motivo)
-- ----------------------------------------------------------------------------
create or replace function modificar_gasto(
  p_actor uuid, p_gasto uuid, p_descripcion text, p_categoria text, p_importe numeric,
  p_responsable text, p_metodo text, p_observaciones text, p_comprobante text,
  p_motivo text, p_ip text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; g gastos; g2 gastos;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede modificar gastos'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la modificación (mínimo 5 caracteres)'; end if;
  if p_importe is null or p_importe <= 0 or p_importe > 9999999 then raise exception 'El importe del gasto no es válido'; end if;
  select * into g from gastos where id = p_gasto for update;
  if not found then raise exception 'Gasto no encontrado'; end if;
  if g.estado = 'anulado' then raise exception 'El gasto está anulado'; end if;
  update gastos set descripcion = btrim(p_descripcion), categoria = p_categoria, importe = p_importe,
         responsable = btrim(p_responsable), metodo_pago = p_metodo,
         observaciones = nullif(btrim(p_observaciones), ''), comprobante = nullif(btrim(p_comprobante), ''),
         actualizado_en = now()
   where id = p_gasto returning * into g2;
  perform _auditar(a.id, 'modificar_gasto', 'gastos', p_gasto::text, to_jsonb(g), to_jsonb(g2), p_motivo, p_ip);
end $$;

create or replace function anular_gasto(p_actor uuid, p_gasto uuid, p_motivo text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; g gastos; g2 gastos;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede anular gastos'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la anulación (mínimo 5 caracteres)'; end if;
  select * into g from gastos where id = p_gasto for update;
  if not found then raise exception 'Gasto no encontrado'; end if;
  if g.estado = 'anulado' then raise exception 'El gasto ya está anulado'; end if;
  update gastos set estado = 'anulado', anulado_en = now(), anulado_por = a.id,
         anulado_motivo = btrim(p_motivo), actualizado_en = now()
   where id = p_gasto returning * into g2;
  perform _auditar(a.id, 'anular_gasto', 'gastos', p_gasto::text, to_jsonb(g), to_jsonb(g2), p_motivo, p_ip);
end $$;

-- ----------------------------------------------------------------------------
-- Cierre diario
-- ----------------------------------------------------------------------------
create or replace function cerrar_registro(p_actor uuid, p_registro uuid, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; r registros_diarios; r2 registros_diarios;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para cerrar registros'; end if;
  select * into r from registros_diarios where id = p_registro for update;
  if not found then raise exception 'Registro no encontrado'; end if;
  if a.rol = 'supervisor' and r.supervisor_id <> a.id then raise exception 'Solo puede cerrar sus propios registros'; end if;
  if r.estado = 'cerrado' then raise exception 'El registro ya fue cerrado'; end if;
  if r.estado = 'anulado' then raise exception 'El registro está anulado'; end if;
  update registros_diarios set estado = 'cerrado', cerrado_en = now(), cerrado_por = a.id, actualizado_en = now()
   where id = p_registro returning * into r2;
  perform _auditar(a.id, 'cerrar_registro', 'registros_diarios', p_registro::text, to_jsonb(r), to_jsonb(r2), null, p_ip);
end $$;

create or replace function reabrir_registro(p_actor uuid, p_registro uuid, p_motivo text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; r registros_diarios; r2 registros_diarios;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede reabrir un cierre'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la reapertura (mínimo 5 caracteres)'; end if;
  select * into r from registros_diarios where id = p_registro for update;
  if not found then raise exception 'Registro no encontrado'; end if;
  if r.estado <> 'cerrado' then raise exception 'Solo se pueden reabrir registros cerrados'; end if;
  update registros_diarios set estado = 'abierto', cerrado_en = null, cerrado_por = null, actualizado_en = now()
   where id = p_registro returning * into r2;
  perform _auditar(a.id, 'reabrir_registro', 'registros_diarios', p_registro::text, to_jsonb(r), to_jsonb(r2), p_motivo, p_ip);
end $$;

create or replace function anular_registro(p_actor uuid, p_registro uuid, p_motivo text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; r registros_diarios; r2 registros_diarios;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede anular registros'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la anulación (mínimo 5 caracteres)'; end if;
  select * into r from registros_diarios where id = p_registro for update;
  if not found then raise exception 'Registro no encontrado'; end if;
  if r.estado = 'anulado' then raise exception 'El registro ya está anulado'; end if;
  update registros_diarios set estado = 'anulado', anulado_en = now(), anulado_por = a.id,
         anulado_motivo = btrim(p_motivo), actualizado_en = now()
   where id = p_registro returning * into r2;
  update gastos set estado = 'anulado', anulado_en = now(), anulado_por = a.id,
         anulado_motivo = 'Registro diario anulado: ' || btrim(p_motivo), actualizado_en = now()
   where registro_id = p_registro and estado = 'activo';
  perform _auditar(a.id, 'anular_registro', 'registros_diarios', p_registro::text, to_jsonb(r), to_jsonb(r2), p_motivo, p_ip);
end $$;

-- ----------------------------------------------------------------------------
-- Agregaciones para dashboard, reportes y metas (excluyen registros y gastos anulados)
-- ----------------------------------------------------------------------------
create or replace function resumen_financiero(p_desde date, p_hasta date, p_supervisor uuid default null)
returns table(dia date, yape_tienda numeric, yape_virtual numeric, plin numeric, tarjeta numeric,
              efectivo numeric, ingresos numeric, gastos numeric, saldo numeric, registros int)
language sql stable security definer set search_path = public as $$
  with dias as (select generate_series(p_desde::timestamp, p_hasta::timestamp, interval '1 day')::date d),
  i as (select fecha d, sum(r.yape_tienda) yt, sum(r.yape_virtual) yv, sum(r.plin) pl, sum(r.tarjeta) ta,
               sum(r.efectivo) ef, sum(r.total_ingresos) t, count(*) n
        from registros_diarios r
        where r.estado <> 'anulado' and r.fecha between p_desde and p_hasta
          and (p_supervisor is null or r.supervisor_id = p_supervisor) group by 1),
  g as (select r.fecha d, sum(x.importe) s
        from gastos x join registros_diarios r on r.id = x.registro_id
        where x.estado = 'activo' and r.estado <> 'anulado' and r.fecha between p_desde and p_hasta
          and (p_supervisor is null or r.supervisor_id = p_supervisor) group by 1)
  select dias.d, coalesce(i.yt,0), coalesce(i.yv,0), coalesce(i.pl,0), coalesce(i.ta,0), coalesce(i.ef,0),
         coalesce(i.t,0), coalesce(g.s,0), coalesce(i.t,0) - coalesce(g.s,0), coalesce(i.n,0)::int
  from dias left join i on i.d = dias.d left join g on g.d = dias.d order by 1
$$;

create or replace function gastos_por_categoria(p_desde date, p_hasta date, p_supervisor uuid default null)
returns table(categoria text, total numeric, cantidad bigint)
language sql stable security definer set search_path = public as $$
  select x.categoria, sum(x.importe), count(*)
  from gastos x join registros_diarios r on r.id = x.registro_id
  where x.estado = 'activo' and r.estado <> 'anulado' and r.fecha between p_desde and p_hasta
    and (p_supervisor is null or r.supervisor_id = p_supervisor)
  group by x.categoria order by 2 desc
$$;

create or replace function rendimiento_supervisores(p_desde date, p_hasta date)
returns table(supervisor_id uuid, nombre text, registros bigint, cerrados bigint,
              ingresos numeric, gastos numeric, saldo numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre,
         count(r.id) filter (where r.estado <> 'anulado'),
         count(r.id) filter (where r.estado = 'cerrado'),
         coalesce(sum(r.total_ingresos) filter (where r.estado <> 'anulado'), 0),
         coalesce(sum(gs.s) filter (where r.estado <> 'anulado'), 0),
         coalesce(sum(r.total_ingresos) filter (where r.estado <> 'anulado'), 0)
           - coalesce(sum(gs.s) filter (where r.estado <> 'anulado'), 0)
  from perfiles p
  left join registros_diarios r on r.supervisor_id = p.id and r.fecha between p_desde and p_hasta
  left join (select registro_id, sum(importe) s from gastos where estado = 'activo' group by 1) gs on gs.registro_id = r.id
  where p.rol = 'supervisor' and p.activo
  group by p.id, p.nombre order by 5 desc
$$;

create or replace function ingresos_acumulados(p_desde date, p_hasta date, p_supervisor uuid default null)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(total_ingresos), 0) from registros_diarios
  where estado <> 'anulado' and fecha between p_desde and p_hasta
    and (p_supervisor is null or supervisor_id = p_supervisor)
$$;

-- Solo la service role (el servidor) puede ejecutar estas funciones.
do $$
declare f text;
begin
  foreach f in array array[
    '_actor(uuid)', '_auditar(uuid,text,text,text,jsonb,jsonb,text,text)',
    'guardar_ingresos(uuid,date,uuid,numeric,numeric,numeric,numeric,numeric,text,text,text)',
    'registrar_gasto(uuid,date,uuid,text,text,numeric,text,text,text,text,text,text,text)',
    'modificar_gasto(uuid,uuid,text,text,numeric,text,text,text,text,text,text)',
    'anular_gasto(uuid,uuid,text,text)',
    'cerrar_registro(uuid,uuid,text)', 'reabrir_registro(uuid,uuid,text,text)', 'anular_registro(uuid,uuid,text,text)',
    'resumen_financiero(date,date,uuid)', 'gastos_por_categoria(date,date,uuid)',
    'rendimiento_supervisores(date,date)', 'ingresos_acumulados(date,date,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- RLS: lectura restringida; escritura directa denegada
-- ----------------------------------------------------------------------------
alter table registros_diarios enable row level security;
alter table gastos            enable row level security;

revoke insert, update, delete on registros_diarios from anon, authenticated;
revoke insert, update, delete on gastos            from anon, authenticated;

drop policy if exists gastos_admin       on gastos;
drop policy if exists gastos_select      on gastos;
drop policy if exists registros_select   on registros_diarios;
drop policy if exists registros_admin    on registros_diarios;

create policy registros_admin  on registros_diarios for select using (rol_actual() = 'administrador');
create policy registros_select on registros_diarios for select using (supervisor_id = auth.uid());
create policy gastos_select    on gastos for select using (
  rol_actual() = 'administrador'
  or registro_id in (select id from registros_diarios where supervisor_id = auth.uid())
);

-- El supervisor ya no consulta información de RR. HH. ni de otros usuarios: se restringen las políticas "staff".
drop policy if exists perfiles_staff on perfiles;
drop policy if exists colab_staff    on colaboradores;
drop policy if exists asist_staff    on asistencias;
drop policy if exists ausen_staff    on ausencias;
create policy perfiles_staff on perfiles        for select using (rol_actual() = 'administrador');
create policy colab_staff    on colaboradores   for select using (rol_actual() = 'administrador');
create policy asist_staff    on asistencias     for select using (rol_actual() = 'administrador');
create policy ausen_staff    on ausencias       for select using (rol_actual() = 'administrador');

-- Metas: administran solo administradores (políticas existentes); se mantiene la lectura propia.
