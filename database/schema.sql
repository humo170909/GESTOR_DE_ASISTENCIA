-- ============================================================================
-- KRD IMPORTACIONES S.A.C. — Esquema COMPLETO v2 (instalación nueva) — PostgreSQL / Supabase
-- Control diario de ingresos por medio de pago, gastos, cierre diario, asistencia (Telegram) y administración.
-- Ejecutar completo en: Supabase Dashboard > SQL Editor (proyecto NUEVO).
-- Roles: administrador | supervisor | colaborador
-- Zona horaria de negocio: America/Lima
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Tipos
-- ----------------------------------------------------------------------------
do $$ begin
  create type rol_usuario as enum ('administrador', 'supervisor', 'colaborador');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- Perfiles (1 a 1 con auth.users)
-- ----------------------------------------------------------------------------
create table if not exists perfiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  usuario     text not null unique check (usuario ~ '^[a-z0-9._-]{3,30}$'),
  email       text not null unique,
  nombre      text not null,
  rol         rol_usuario not null default 'colaborador',
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);

-- Rol del usuario autenticado (usado por RLS)
create or replace function rol_actual() returns rol_usuario
language sql stable security definer set search_path = public as $$
  select rol from perfiles where id = auth.uid() and activo
$$;

-- ----------------------------------------------------------------------------
-- Colaboradores (el horario de cada uno está en horarios_colaborador)
-- ----------------------------------------------------------------------------
create table if not exists colaboradores (
  id                uuid primary key default gen_random_uuid(),
  perfil_id         uuid unique references perfiles(id) on delete set null,
  nombres           text not null,
  apellidos         text not null,
  dni               text not null unique check (dni ~ '^[0-9]{8}$'),
  cargo             text not null,
  area              text not null,
  fecha_ingreso     date not null default current_date,
  estado_laboral    text not null default 'activo' check (estado_laboral in ('activo','suspendido','cesado')),
  creado_en         timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Asistencia
-- ----------------------------------------------------------------------------
create table if not exists asistencias (
  id                          uuid primary key default gen_random_uuid(),
  colaborador_id              uuid not null references colaboradores(id) on delete cascade,
  fecha                       date not null,
  hora_programada_entrada     time,
  hora_programada_salida      time,
  entrada                     timestamptz,
  salida                      timestamptz,
  minutos_tardanza            int not null default 0,
  minutos_salida_anticipada   int not null default 0,
  estado                      text not null default 'presente'
                              check (estado in ('presente','tarde','falta','permiso','descanso','vacaciones','justificado')),
  origen                      text not null default 'web' check (origen in ('web','manual')),
  observacion                 text,
  creado_en                   timestamptz not null default now(),
  unique (colaborador_id, fecha)         -- evita registros duplicados por día
);
create index if not exists asistencias_fecha_idx on asistencias(fecha);

create table if not exists ausencias (
  id              uuid primary key default gen_random_uuid(),
  colaborador_id  uuid not null references colaboradores(id) on delete cascade,
  tipo            text not null check (tipo in ('permiso','descanso','vacaciones','justificacion')),
  fecha_inicio    date not null,
  fecha_fin       date not null,
  motivo          text,
  registrado_por  uuid references perfiles(id),
  creado_en       timestamptz not null default now(),
  check (fecha_fin >= fecha_inicio)
);

-- ----------------------------------------------------------------------------
-- Metas comerciales
-- ----------------------------------------------------------------------------
create table if not exists metas (
  id            uuid primary key default gen_random_uuid(),
  periodo       text not null check (periodo in ('diaria','semanal','mensual')),
  vendedor_id   uuid references perfiles(id) on delete cascade,  -- null = meta general
  monto         numeric(12,2) not null check (monto > 0),
  fecha_inicio  date not null,
  fecha_fin     date not null,
  creado_en     timestamptz not null default now(),
  check (fecha_fin >= fecha_inicio)
);

-- ----------------------------------------------------------------------------
-- Gastos (solo administrador)
-- ----------------------------------------------------------------------------
create table if not exists gastos (
  id            uuid primary key default gen_random_uuid(),
  descripcion   text not null,
  categoria     text not null check (categoria in
                ('alquiler','servicios','transporte','sueldos','alimentacion','compras','mantenimiento','otros')),
  importe       numeric(12,2) not null check (importe > 0),
  fecha         date not null default current_date,
  responsable   text not null,
  metodo_pago   text not null check (metodo_pago in ('efectivo','yape','plin','transferencia','tarjeta')),
  comprobante   text,
  registrado_por uuid references perfiles(id),
  creado_en     timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on gastos(fecha);

-- ----------------------------------------------------------------------------
-- Auditoría y configuración
-- ----------------------------------------------------------------------------
create table if not exists auditoria (
  id          bigint generated always as identity primary key,
  usuario_id  uuid references perfiles(id) on delete set null,
  accion      text not null,         -- login, logout, login_fallido, crear, modificar, eliminar...
  entidad     text,
  entidad_id  text,
  detalle     jsonb,
  ip          text,
  creado_en   timestamptz not null default now()
);
create index if not exists auditoria_fecha_idx on auditoria(creado_en desc);

create table if not exists configuracion (
  clave  text primary key,
  valor  jsonb not null
);

-- ----------------------------------------------------------------------------
-- Funciones de agregación (solo las usa el servidor con la service role)
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- Row Level Security
-- El servidor Next.js usa la service role (bypassa RLS) y valida roles por su
-- cuenta. Estas políticas protegen el acceso directo con la clave anónima.
-- ----------------------------------------------------------------------------
alter table perfiles               enable row level security;
alter table colaboradores          enable row level security;
alter table asistencias            enable row level security;
alter table ausencias              enable row level security;
alter table metas                  enable row level security;
alter table gastos                 enable row level security;
alter table auditoria              enable row level security;
alter table configuracion          enable row level security;

-- perfiles
create policy perfiles_self   on perfiles for select using (id = auth.uid());
create policy perfiles_staff  on perfiles for select using (rol_actual() in ('administrador','supervisor'));
create policy perfiles_admin  on perfiles for all    using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- colaboradores / asistencia / ausencias
create policy colab_self      on colaboradores for select using (perfil_id = auth.uid());
create policy colab_staff     on colaboradores for select using (rol_actual() in ('administrador','supervisor'));
create policy colab_admin     on colaboradores for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

create policy asist_self      on asistencias for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));
create policy asist_staff     on asistencias for select using (rol_actual() in ('administrador','supervisor'));
create policy asist_admin     on asistencias for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

create policy ausen_self      on ausencias for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));
create policy ausen_staff     on ausencias for select using (rol_actual() in ('administrador','supervisor'));
create policy ausen_admin     on ausencias for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- metas
create policy metas_read      on metas for select using (auth.uid() is not null and (vendedor_id is null or vendedor_id = auth.uid() or rol_actual() in ('administrador','supervisor')));
create policy metas_admin     on metas for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- auditoría y configuración: exclusivo administrador
create policy audit_admin     on auditoria for select using (rol_actual() = 'administrador');
create policy config_admin    on configuracion for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');


-- ============================================================================
-- REGISTRO DIARIO (idéntico a migrations/002_registro_diario.sql)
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

-- ============================================================================
-- RR. HH.: HORARIOS POR COLABORADOR, JUSTIFICACIONES Y PERMISOS (idéntico a migrations/004_rrhh_horarios_permisos.sql)
-- ============================================================================
-- ----------------------------------------------------------------------------
-- Borrado bloqueado (mensaje genérico; se reutiliza para registros financieros y de RR. HH.)
-- ----------------------------------------------------------------------------
create or replace function bloquear_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'Este registro no se elimina; use la anulación o cancelación con justificación.';
end $$;

-- ----------------------------------------------------------------------------
-- Asistencias: cómo se evaluó la entrada
-- ----------------------------------------------------------------------------
alter table asistencias add column if not exists evaluacion text
  check (evaluacion is null or evaluacion in ('puntual','tarde','sin_horario','sin_tolerancia'));
alter table asistencias add column if not exists tolerancia_aplicada int;

-- ----------------------------------------------------------------------------
-- Horarios por colaborador (versiones)
-- ----------------------------------------------------------------------------
create table if not exists horarios_colaborador (
  id               uuid primary key default gen_random_uuid(),
  colaborador_id   uuid not null references colaboradores(id) on delete restrict,
  vigente_desde    date not null,                  -- fecha afectada
  solo_fecha       boolean not null default false, -- true: excepción de un solo día; false: rige desde la fecha en adelante
  es_descanso      boolean not null default false, -- true: ese día es de descanso
  hora_entrada     time,
  hora_salida      time,
  descanso_inicio  time,                           -- pausa dentro de la jornada (refrigerio)
  descanso_fin     time,
  dias_laborables  int[],                          -- 1=lunes … 7=domingo (solo versiones regulares)
  motivo           text,
  creado_por       uuid references perfiles(id),
  creado_en        timestamptz not null default now(),
  check (es_descanso or (hora_entrada is not null and hora_salida is not null and hora_salida > hora_entrada)),
  check (solo_fecha or es_descanso or (dias_laborables is not null and cardinality(dias_laborables) > 0)),
  check ((descanso_inicio is null) = (descanso_fin is null))
);
create index if not exists horarios_colab_idx on horarios_colaborador (colaborador_id, vigente_desde);

-- ----------------------------------------------------------------------------
-- Justificación de tardanzas (independiente de la tardanza: NO la elimina)
-- ----------------------------------------------------------------------------
create table if not exists justificaciones_tardanza (
  id                   uuid primary key default gen_random_uuid(),
  asistencia_id        uuid not null unique references asistencias(id) on delete restrict,
  colaborador_id       uuid not null references colaboradores(id) on delete restrict,
  fecha                date not null,
  hora_programada      time not null,
  hora_real            timestamptz not null,
  minutos_tardanza     int not null check (minutos_tardanza > 0),
  motivo               text not null check (char_length(motivo) between 5 and 500),
  justificado_en       timestamptz not null default now(),
  registrado_por       uuid references perfiles(id),
  origen               text not null check (origen in ('colaborador','supervisor','administrador')),
  estado_revision      text not null default 'pendiente' check (estado_revision in ('pendiente','revisada','observada')),
  revisado_por         uuid references perfiles(id),
  revisado_en          timestamptz,
  observacion_revision text
);
create index if not exists justificaciones_fecha_idx on justificaciones_tardanza (fecha);

create table if not exists justificaciones_notas (
  id               uuid primary key default gen_random_uuid(),
  justificacion_id uuid not null references justificaciones_tardanza(id) on delete restrict,
  autor_id         uuid not null references perfiles(id),
  nota             text not null check (char_length(nota) between 3 and 500),
  creado_en        timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Solicitudes de permiso
-- ----------------------------------------------------------------------------
create table if not exists solicitudes_permiso (
  id                   uuid primary key default gen_random_uuid(),
  colaborador_id       uuid not null references colaboradores(id) on delete restrict,
  tipo                 text not null check (tipo in ('personal','salud','familiar','administrativo','otros')),
  fecha_solicitud      date not null default ((now() at time zone 'America/Lima')::date),
  fecha_inicio         date not null,
  fecha_fin            date not null,
  hora_inicio          time,                 -- solo si el permiso es por horas
  hora_fin             time,
  motivo               text not null check (char_length(motivo) between 5 and 500),
  observaciones        text check (observaciones is null or char_length(observaciones) <= 500),
  documento_path       text,                 -- sustento en Storage (bucket privado "permisos")
  estado               text not null default 'pendiente'
                       check (estado in ('pendiente','aprobado','rechazado','observado','cancelado')),
  con_goce             boolean,              -- null = por definir (no se asume que todo permiso es remunerado)
  creado_por           uuid not null references perfiles(id),
  creado_en            timestamptz not null default now(),
  resuelto_por         uuid references perfiles(id),
  resuelto_en          timestamptz,
  resolucion_motivo    text,
  comunicado_en        timestamptz,
  comunicado_por       uuid references perfiles(id),
  comunicacion_medio   text check (comunicacion_medio is null or comunicacion_medio in ('presencial','telefono','whatsapp','telegram','correo','otro')),
  comunicacion_constancia text,
  cancelado_motivo     text,
  check (fecha_fin >= fecha_inicio),
  check ((hora_inicio is null) = (hora_fin is null)),
  check (hora_inicio is null or (fecha_inicio = fecha_fin and hora_fin > hora_inicio))
);
create index if not exists solicitudes_permiso_idx on solicitudes_permiso (colaborador_id, fecha_inicio);

-- Las ausencias derivadas de un permiso aprobado enlazan a su solicitud
alter table ausencias add column if not exists solicitud_id uuid references solicitudes_permiso(id);

-- Historial inmutable: nada de esto se borra
drop trigger if exists horarios_colab_no_delete on horarios_colaborador;
create trigger horarios_colab_no_delete before delete on horarios_colaborador for each row execute function bloquear_borrado();
drop trigger if exists justif_no_delete on justificaciones_tardanza;
create trigger justif_no_delete before delete on justificaciones_tardanza for each row execute function bloquear_borrado();
drop trigger if exists justif_notas_no_delete on justificaciones_notas;
create trigger justif_notas_no_delete before delete on justificaciones_notas for each row execute function bloquear_borrado();
drop trigger if exists permisos_no_delete on solicitudes_permiso;
create trigger permisos_no_delete before delete on solicitudes_permiso for each row execute function bloquear_borrado();

-- Las versiones de horario tampoco se modifican (solo se agregan nuevas)
create or replace function horarios_inmutables() returns trigger
language plpgsql as $$
begin
  raise exception 'Las versiones de horario no se modifican; registre una nueva versión.';
end $$;
drop trigger if exists horarios_colab_no_update on horarios_colaborador;
create trigger horarios_colab_no_update before update on horarios_colaborador for each row execute function horarios_inmutables();

-- Horario vigente de un colaborador en una fecha (una fila con id nulo = sin horario)
create or replace function horario_efectivo(p_colab uuid, p_fecha date) returns horarios_colaborador
language sql stable security definer set search_path = public as $$
  select h.* from horarios_colaborador h
  where h.colaborador_id = p_colab
    and ((h.solo_fecha and h.vigente_desde = p_fecha) or (not h.solo_fecha and h.vigente_desde <= p_fecha))
  order by h.solo_fecha desc, h.vigente_desde desc, h.creado_en desc
  limit 1
$$;

create or replace function _laborable(h horarios_colaborador, f date) returns boolean
language sql immutable as $$
  select h.id is not null and not h.es_descanso
     and (h.solo_fecha or extract(isodow from f)::int = any (h.dias_laborables))
$$;

-- ----------------------------------------------------------------------------
-- Registrar / modificar horario (administrador y supervisora)
-- ----------------------------------------------------------------------------
create or replace function guardar_horario(
  p_actor uuid, p_colaborador uuid, p_fecha date, p_modo text,
  p_entrada time, p_salida time, p_desc_ini time, p_desc_fin time, p_dias int[],
  p_motivo text default null, p_ip text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a perfiles; c colaboradores; ant horarios_colaborador; nuevo horarios_colaborador; existe boolean;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para modificar horarios'; end if;
  select * into c from colaboradores where id = p_colaborador;
  if not found then raise exception 'Colaborador no encontrado'; end if;
  if c.estado_laboral <> 'activo' then raise exception 'El colaborador no está activo'; end if;
  if p_modo not in ('regular','solo_fecha','descanso') then raise exception 'Tipo de horario no válido'; end if;
  if p_fecha is null then raise exception 'Indique la fecha afectada'; end if;
  if a.rol = 'supervisor' and p_fecha < _hoy() then
    raise exception 'La supervisora solo puede modificar horarios desde hoy en adelante';
  end if;
  if p_fecha > _hoy() + 366 then raise exception 'La fecha afectada está demasiado lejos'; end if;

  if p_modo <> 'descanso' then
    if p_entrada is null or p_salida is null then raise exception 'Indique la hora de entrada y de salida'; end if;
    if p_salida <= p_entrada then raise exception 'La hora de salida debe ser posterior a la de entrada'; end if;
    if (p_desc_ini is null) <> (p_desc_fin is null) then raise exception 'Indique el inicio y el fin del descanso'; end if;
    if p_desc_ini is not null and not (p_desc_ini >= p_entrada and p_desc_fin > p_desc_ini and p_desc_fin <= p_salida) then
      raise exception 'El descanso debe estar dentro de la jornada';
    end if;
  end if;
  if p_modo = 'regular' and (p_dias is null or cardinality(p_dias) = 0
       or exists (select 1 from unnest(p_dias) d where d < 1 or d > 7)) then
    raise exception 'Seleccione los días laborables';
  end if;

  ant := horario_efectivo(p_colaborador, p_fecha);
  existe := ant.id is not null;
  if existe and char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Indique el motivo de la modificación (mínimo 5 caracteres)';
  end if;

  insert into horarios_colaborador (colaborador_id, vigente_desde, solo_fecha, es_descanso, hora_entrada, hora_salida,
                                    descanso_inicio, descanso_fin, dias_laborables, motivo, creado_por)
  values (p_colaborador, p_fecha, p_modo <> 'regular', p_modo = 'descanso',
          case when p_modo = 'descanso' then null else p_entrada end,
          case when p_modo = 'descanso' then null else p_salida end,
          case when p_modo = 'descanso' then null else p_desc_ini end,
          case when p_modo = 'descanso' then null else p_desc_fin end,
          case when p_modo = 'regular' then p_dias end,
          nullif(btrim(p_motivo), ''), a.id)
  returning * into nuevo;

  perform _auditar(a.id, case when existe then 'modificar_horario' else 'asignar_horario' end,
                   'horarios_colaborador', nuevo.id::text,
                   case when existe then to_jsonb(ant) end,
                   to_jsonb(nuevo) || jsonb_build_object('colaborador', c.nombres || ' ' || c.apellidos),
                   p_motivo, p_ip);
  return nuevo.id;
end $$;

-- ----------------------------------------------------------------------------
-- Justificaciones de tardanza
-- ----------------------------------------------------------------------------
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

create or replace function agregar_nota_justificacion(p_actor uuid, p_justificacion uuid, p_nota text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; nid uuid;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para registrar seguimiento'; end if;
  if not exists (select 1 from justificaciones_tardanza where id = p_justificacion) then raise exception 'Justificación no encontrada'; end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 3 then raise exception 'Escriba la nota de seguimiento'; end if;
  insert into justificaciones_notas (justificacion_id, autor_id, nota) values (p_justificacion, a.id, btrim(p_nota)) returning id into nid;
  perform _auditar(a.id, 'nota_justificacion', 'justificaciones_tardanza', p_justificacion::text, null,
                   jsonb_build_object('nota', btrim(p_nota)), null, p_ip);
end $$;

create or replace function revisar_justificacion(p_actor uuid, p_justificacion uuid, p_estado text, p_observacion text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; j justificaciones_tardanza; j2 justificaciones_tardanza;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede revisar justificaciones'; end if;
  if p_estado not in ('revisada','observada') then raise exception 'Estado de revisión no válido'; end if;
  if p_estado = 'observada' and char_length(btrim(coalesce(p_observacion, ''))) < 5 then
    raise exception 'Indique la observación (mínimo 5 caracteres)';
  end if;
  select * into j from justificaciones_tardanza where id = p_justificacion for update;
  if not found then raise exception 'Justificación no encontrada'; end if;
  update justificaciones_tardanza set estado_revision = p_estado, revisado_por = a.id, revisado_en = now(),
         observacion_revision = nullif(btrim(p_observacion), '')
   where id = p_justificacion returning * into j2;
  perform _auditar(a.id, 'revisar_justificacion', 'justificaciones_tardanza', p_justificacion::text, to_jsonb(j), to_jsonb(j2), p_observacion, p_ip);
end $$;

create or replace function modificar_justificacion(p_actor uuid, p_justificacion uuid, p_motivo_nuevo text, p_motivo_cambio text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; j justificaciones_tardanza; j2 justificaciones_tardanza;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede modificar justificaciones'; end if;
  if char_length(btrim(coalesce(p_motivo_cambio, ''))) < 5 then raise exception 'Indique por qué modifica la justificación (mínimo 5 caracteres)'; end if;
  if char_length(btrim(coalesce(p_motivo_nuevo, ''))) < 5 then raise exception 'El motivo de la tardanza debe tener al menos 5 caracteres'; end if;
  select * into j from justificaciones_tardanza where id = p_justificacion for update;
  if not found then raise exception 'Justificación no encontrada'; end if;
  update justificaciones_tardanza set motivo = btrim(p_motivo_nuevo) where id = p_justificacion returning * into j2;
  perform _auditar(a.id, 'modificar_justificacion', 'justificaciones_tardanza', p_justificacion::text, to_jsonb(j), to_jsonb(j2), p_motivo_cambio, p_ip);
end $$;

-- ----------------------------------------------------------------------------
-- Solicitudes de permiso
-- ----------------------------------------------------------------------------
create or replace function crear_solicitud_permiso(
  p_actor uuid, p_colaborador uuid, p_tipo text, p_inicio date, p_fin date, p_hora_ini time, p_hora_fin time,
  p_motivo text, p_observaciones text, p_documento text, p_ip text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare a perfiles; c colaboradores; sid uuid; s solicitudes_permiso;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para crear solicitudes de permiso'; end if;
  select * into c from colaboradores where id = p_colaborador;
  if not found or c.estado_laboral <> 'activo' then raise exception 'Colaborador no válido'; end if;
  if p_tipo not in ('personal','salud','familiar','administrativo','otros') then raise exception 'Tipo de permiso no válido'; end if;
  if p_inicio is null or p_fin is null or p_fin < p_inicio then raise exception 'La fecha final no puede ser anterior a la inicial'; end if;
  if (p_hora_ini is null) <> (p_hora_fin is null) then raise exception 'Indique la hora de inicio y la de finalización'; end if;
  if p_hora_ini is not null and (p_inicio <> p_fin or p_hora_fin <= p_hora_ini) then
    raise exception 'El permiso por horas debe ser de un solo día y con hora final posterior a la inicial';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indique el motivo del permiso (mínimo 5 caracteres)'; end if;
  if a.rol = 'supervisor' and p_inicio < _hoy() - 7 then raise exception 'La supervisora solo puede registrar permisos de hasta 7 días atrás'; end if;
  if p_hora_ini is null and exists (
       select 1 from solicitudes_permiso q
       where q.colaborador_id = p_colaborador and q.estado in ('pendiente','aprobado','observado')
         and q.hora_inicio is null and q.fecha_inicio <= p_fin and q.fecha_fin >= p_inicio) then
    raise exception 'Ya existe una solicitud vigente para esas fechas';
  end if;
  insert into solicitudes_permiso (colaborador_id, tipo, fecha_inicio, fecha_fin, hora_inicio, hora_fin, motivo, observaciones, documento_path, creado_por)
  values (p_colaborador, p_tipo, p_inicio, p_fin, p_hora_ini, p_hora_fin, btrim(p_motivo), nullif(btrim(p_observaciones), ''), p_documento, a.id)
  returning id into sid;
  select * into s from solicitudes_permiso where id = sid;
  perform _auditar(a.id, 'crear_permiso', 'solicitudes_permiso', sid::text, null,
                   to_jsonb(s) || jsonb_build_object('colaborador', c.nombres || ' ' || c.apellidos), null, p_ip);
  return sid;
end $$;

create or replace function resolver_permiso(
  p_actor uuid, p_solicitud uuid, p_estado text, p_motivo text, p_con_goce boolean, p_ip text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; s solicitudes_permiso; s2 solicitudes_permiso;
begin
  a := _actor(p_actor);
  if a.rol <> 'administrador' then raise exception 'Solo el administrador puede resolver permisos'; end if;
  if p_estado not in ('aprobado','rechazado','observado') then raise exception 'Resolución no válida'; end if;
  if p_estado in ('rechazado','observado') and char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Indique el motivo de la resolución (mínimo 5 caracteres)';
  end if;
  select * into s from solicitudes_permiso where id = p_solicitud for update;
  if not found then raise exception 'Solicitud no encontrada'; end if;
  if s.estado not in ('pendiente','observado') then raise exception 'La solicitud ya fue resuelta o cancelada'; end if;
  update solicitudes_permiso set estado = p_estado, resuelto_por = a.id, resuelto_en = now(),
         resolucion_motivo = nullif(btrim(p_motivo), ''),
         con_goce = case when p_estado = 'aprobado' then p_con_goce else null end,
         comunicado_en = null, comunicado_por = null, comunicacion_medio = null, comunicacion_constancia = null
   where id = p_solicitud returning * into s2;
  -- Un permiso de día(s) completo(s) aprobado alimenta la asistencia (no se marca falta ni se exige entrada)
  if p_estado = 'aprobado' and s.hora_inicio is null then
    insert into ausencias (colaborador_id, tipo, fecha_inicio, fecha_fin, motivo, registrado_por, solicitud_id)
    values (s.colaborador_id, 'permiso', s.fecha_inicio, s.fecha_fin, s.motivo, a.id, s.id);
  end if;
  perform _auditar(a.id, 'resolver_permiso', 'solicitudes_permiso', p_solicitud::text, to_jsonb(s), to_jsonb(s2), p_motivo, p_ip);
end $$;

create or replace function cancelar_permiso(p_actor uuid, p_solicitud uuid, p_motivo text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; s solicitudes_permiso; s2 solicitudes_permiso;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para cancelar solicitudes'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indique el motivo de la cancelación (mínimo 5 caracteres)'; end if;
  select * into s from solicitudes_permiso where id = p_solicitud for update;
  if not found then raise exception 'Solicitud no encontrada'; end if;
  if s.estado in ('cancelado','rechazado') then raise exception 'La solicitud ya está cerrada'; end if;
  if s.estado = 'aprobado' and a.rol <> 'administrador' then raise exception 'Solo el administrador puede cancelar un permiso aprobado'; end if;
  if a.rol = 'supervisor' and s.creado_por <> a.id then raise exception 'Solo puede cancelar las solicitudes que usted registró'; end if;
  update solicitudes_permiso set estado = 'cancelado', cancelado_motivo = btrim(p_motivo) where id = p_solicitud returning * into s2;
  delete from ausencias where solicitud_id = p_solicitud;   -- dato derivado; el rastro queda en la solicitud y la auditoría
  perform _auditar(a.id, 'cancelar_permiso', 'solicitudes_permiso', p_solicitud::text, to_jsonb(s), to_jsonb(s2), p_motivo, p_ip);
end $$;

create or replace function comunicar_permiso(p_actor uuid, p_solicitud uuid, p_medio text, p_constancia text, p_ip text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a perfiles; s solicitudes_permiso; s2 solicitudes_permiso;
begin
  a := _actor(p_actor);
  if a.rol not in ('administrador','supervisor') then raise exception 'No tiene permiso para registrar la comunicación'; end if;
  if p_medio not in ('presencial','telefono','whatsapp','telegram','correo','otro') then raise exception 'Medio de comunicación no válido'; end if;
  if char_length(btrim(coalesce(p_constancia, ''))) < 5 then raise exception 'Escriba la constancia de comunicación (mínimo 5 caracteres)'; end if;
  select * into s from solicitudes_permiso where id = p_solicitud for update;
  if not found then raise exception 'Solicitud no encontrada'; end if;
  if s.estado not in ('aprobado','rechazado','observado') then raise exception 'Solo se comunican resoluciones emitidas'; end if;
  if s.comunicado_en is not null then raise exception 'La resolución ya fue comunicada'; end if;
  update solicitudes_permiso set comunicado_en = now(), comunicado_por = a.id, comunicacion_medio = p_medio,
         comunicacion_constancia = btrim(p_constancia)
   where id = p_solicitud returning * into s2;
  perform _auditar(a.id, 'comunicar_permiso', 'solicitudes_permiso', p_solicitud::text, to_jsonb(s), to_jsonb(s2), null, p_ip);
end $$;

-- ----------------------------------------------------------------------------
-- Resumen mensual de asistencia con horarios por colaborador (sin horario => no se cuentan faltas)
-- ----------------------------------------------------------------------------
create or replace function resumen_asistencia_mensual(p_mes date)
returns table(colaborador_id uuid, nombre text, dias_asistidos int, tardanzas int, minutos_tardanza int,
              salidas_anticipadas int, minutos_salida_anticipada int, faltas int)
language sql stable security definer set search_path = public as $$
  with r as (
    select date_trunc('month', p_mes)::date as ini,
           least((date_trunc('month', p_mes) + interval '1 month - 1 day')::date,
                 (now() at time zone 'America/Lima')::date - 1) as ult_falta, -- las faltas se cuentan hasta ayer
           least((date_trunc('month', p_mes) + interval '1 month - 1 day')::date,
                 (now() at time zone 'America/Lima')::date) as fin
  )
  select c.id, c.apellidos || ', ' || c.nombres,
    coalesce(sum((a.entrada is not null)::int), 0)::int,
    coalesce(sum((a.minutos_tardanza > 0)::int), 0)::int,
    coalesce(sum(a.minutos_tardanza), 0)::int,
    coalesce(sum((a.minutos_salida_anticipada > 0)::int), 0)::int,
    coalesce(sum(a.minutos_salida_anticipada), 0)::int,
    (select count(*) from r, generate_series(r.ini::timestamp, r.ult_falta::timestamp, interval '1 day') gs(d)
      cross join lateral horario_efectivo(c.id, gs.d::date) h
      where gs.d::date >= c.fecha_ingreso
        and _laborable(h, gs.d::date)
        and not exists (select 1 from asistencias x where x.colaborador_id = c.id and x.fecha = gs.d::date
                        and (x.entrada is not null or x.estado in ('permiso','descanso','vacaciones','justificado')))
        and not exists (select 1 from ausencias z where z.colaborador_id = c.id and gs.d::date between z.fecha_inicio and z.fecha_fin)
    )::int
  from colaboradores c
  left join asistencias a on a.colaborador_id = c.id
       and a.fecha between (select ini from r) and (select fin from r)
  where c.estado_laboral = 'activo'
  group by c.id
  order by 2
$$;

-- ----------------------------------------------------------------------------
-- Privilegios: solo la service role ejecuta las funciones; tablas sin escritura directa
-- ----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'horario_efectivo(uuid,date)',
    'guardar_horario(uuid,uuid,date,text,time,time,time,time,int[],text,text)',
    'registrar_justificacion(uuid,uuid,uuid,text,text,text)',
    'agregar_nota_justificacion(uuid,uuid,text,text)',
    'revisar_justificacion(uuid,uuid,text,text,text)',
    'modificar_justificacion(uuid,uuid,text,text,text)',
    'crear_solicitud_permiso(uuid,uuid,text,date,date,time,time,text,text,text,text)',
    'resolver_permiso(uuid,uuid,text,text,boolean,text)',
    'cancelar_permiso(uuid,uuid,text,text)',
    'comunicar_permiso(uuid,uuid,text,text,text)',
    'resumen_asistencia_mensual(date)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

alter table horarios_colaborador     enable row level security;
alter table justificaciones_tardanza enable row level security;
alter table justificaciones_notas    enable row level security;
alter table solicitudes_permiso      enable row level security;

revoke insert, update, delete on horarios_colaborador, justificaciones_tardanza, justificaciones_notas, solicitudes_permiso from anon, authenticated;

drop policy if exists horarios_colab_staff   on horarios_colaborador;
drop policy if exists horarios_colab_self    on horarios_colaborador;
drop policy if exists justif_staff           on justificaciones_tardanza;
drop policy if exists justif_self            on justificaciones_tardanza;
drop policy if exists justif_notas_staff     on justificaciones_notas;
drop policy if exists permisos_staff         on solicitudes_permiso;
drop policy if exists permisos_self          on solicitudes_permiso;

create policy horarios_colab_staff on horarios_colaborador for select using (rol_actual() in ('administrador','supervisor'));
create policy horarios_colab_self  on horarios_colaborador for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));
create policy justif_staff         on justificaciones_tardanza for select using (rol_actual() in ('administrador','supervisor'));
create policy justif_self          on justificaciones_tardanza for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));
create policy justif_notas_staff   on justificaciones_notas for select using (rol_actual() in ('administrador','supervisor'));
create policy permisos_staff       on solicitudes_permiso for select using (rol_actual() in ('administrador','supervisor'));
create policy permisos_self        on solicitudes_permiso for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));

-- La supervisora consulta personal, asistencias y ausencias (la escritura sigue reservada a funciones/servidor)
drop policy if exists colab_staff on colaboradores;
drop policy if exists asist_staff on asistencias;
drop policy if exists ausen_staff on ausencias;
create policy colab_staff on colaboradores for select using (rol_actual() in ('administrador','supervisor'));
create policy asist_staff on asistencias   for select using (rol_actual() in ('administrador','supervisor'));
create policy ausen_staff on ausencias     for select using (rol_actual() in ('administrador','supervisor'));

-- ============================================================================
-- ENDURECIMIENTO DE SEGURIDAD (idéntico a migrations/007_endurecimiento_seguridad.sql)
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

-- Primer administrador: se crea desde la plataforma (/instalacion). No se siembran horarios.

-- (a continuación, idéntico a migrations/009_modificaciones_auditadas.sql)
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
