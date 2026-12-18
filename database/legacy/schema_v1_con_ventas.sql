-- ============================================================================
-- KRD IMPORTACIONES S.A.C. — Esquema de base de datos (PostgreSQL / Supabase)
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
-- Horarios y colaboradores
-- ----------------------------------------------------------------------------
create table if not exists horarios (
  id               uuid primary key default gen_random_uuid(),
  nombre           text not null unique,
  hora_entrada     time not null default '08:00',
  hora_salida      time not null default '17:00',
  tolerancia_min   int  not null default 5 check (tolerancia_min >= 0),
  dias_laborables  int[] not null default '{1,2,3,4,5,6}', -- 1=lunes ... 7=domingo
  activo           boolean not null default true
);

create table if not exists colaboradores (
  id                uuid primary key default gen_random_uuid(),
  perfil_id         uuid unique references perfiles(id) on delete set null,
  nombres           text not null,
  apellidos         text not null,
  dni               text not null unique check (dni ~ '^[0-9]{8}$'),
  cargo             text not null,
  area              text not null,
  horario_id        uuid references horarios(id),
  fecha_ingreso     date not null default current_date,
  estado_laboral    text not null default 'activo' check (estado_laboral in ('activo','suspendido','cesado')),
  telegram_id       bigint unique,
  telegram_usuario  text,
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
  origen                      text not null default 'web' check (origen in ('telegram','web','manual')),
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
-- Telegram
-- ----------------------------------------------------------------------------
create table if not exists telegram_vinculos (
  id              uuid primary key default gen_random_uuid(),
  colaborador_id  uuid not null references colaboradores(id) on delete cascade,
  codigo_hash     text not null unique,            -- sha256 del código (no se guarda en claro)
  expira_en       timestamptz not null,
  usado_en        timestamptz,
  creado_por      uuid references perfiles(id),
  creado_en       timestamptz not null default now()
);

create table if not exists telegram_logs (
  id              bigint generated always as identity primary key,
  update_id       bigint unique,                   -- idempotencia del webhook
  chat_id         bigint,
  colaborador_id  uuid references colaboradores(id) on delete set null,
  comando         text,
  resultado       text,
  creado_en       timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Inventario
-- ----------------------------------------------------------------------------
create table if not exists proveedores (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null,
  ruc       text unique,
  telefono  text,
  email     text,
  activo    boolean not null default true
);

create table if not exists productos (
  id              uuid primary key default gen_random_uuid(),
  codigo          text not null unique,
  nombre          text not null,
  categoria       text,
  proveedor_id    uuid references proveedores(id),
  precio_compra   numeric(12,2) not null default 0 check (precio_compra >= 0),
  precio_venta    numeric(12,2) not null default 0 check (precio_venta >= 0),
  stock           int not null default 0 check (stock >= 0),
  stock_minimo    int not null default 0 check (stock_minimo >= 0),
  activo          boolean not null default true,
  creado_en       timestamptz not null default now()
);

create table if not exists movimientos_inventario (
  id            uuid primary key default gen_random_uuid(),
  producto_id   uuid not null references productos(id) on delete cascade,
  tipo          text not null check (tipo in ('entrada','salida','ajuste')),
  cantidad      int not null check (cantidad > 0),
  motivo        text,
  referencia    text,
  usuario_id    uuid references perfiles(id),
  creado_en     timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Ventas
-- ----------------------------------------------------------------------------
create sequence if not exists venta_codigo_seq;

create table if not exists ventas (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique default ('V-' || lpad(nextval('venta_codigo_seq')::text, 6, '0')),
  vendedor_id   uuid not null references perfiles(id),
  metodo_pago   text not null check (metodo_pago in ('efectivo','yape','plin','transferencia','tarjeta')),
  subtotal      numeric(12,2) not null check (subtotal >= 0),
  descuento     numeric(12,2) not null default 0 check (descuento >= 0),
  total         numeric(12,2) not null check (total >= 0),
  costo_total   numeric(12,2) not null default 0,       -- para calcular ganancia
  estado        text not null default 'completada' check (estado in ('completada','anulada')),
  creado_en     timestamptz not null default now()
);
create index if not exists ventas_fecha_idx on ventas(creado_en);

create table if not exists venta_items (
  id               uuid primary key default gen_random_uuid(),
  venta_id         uuid not null references ventas(id) on delete cascade,
  producto_id      uuid not null references productos(id),
  cantidad         int not null check (cantidad > 0),
  precio_unitario  numeric(12,2) not null check (precio_unitario >= 0),
  costo_unitario   numeric(12,2) not null default 0,
  descuento        numeric(12,2) not null default 0 check (descuento >= 0)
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
-- Función transaccional: registrar venta + descontar stock + movimientos
-- (la invoca solo el servidor con la clave de servicio)
-- ----------------------------------------------------------------------------
create or replace function crear_venta(
  p_vendedor uuid, p_metodo text, p_descuento numeric, p_items jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_subtotal numeric := 0; v_costo numeric := 0;
  it jsonb; prod productos%rowtype; cant int; precio numeric;
begin
  if jsonb_array_length(p_items) = 0 then raise exception 'La venta no tiene productos'; end if;
  insert into ventas(vendedor_id, metodo_pago, subtotal, descuento, total)
    values (p_vendedor, p_metodo, 0, 0, 0) returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    cant := (it->>'cantidad')::int;
    select * into prod from productos where id = (it->>'producto_id')::uuid and activo for update;
    if not found then raise exception 'Producto no encontrado'; end if;
    if prod.stock < cant then raise exception 'Stock insuficiente para %', prod.nombre; end if;
    precio := coalesce((it->>'precio_unitario')::numeric, prod.precio_venta);
    insert into venta_items(venta_id, producto_id, cantidad, precio_unitario, costo_unitario)
      values (v_id, prod.id, cant, precio, prod.precio_compra);
    update productos set stock = stock - cant where id = prod.id;
    insert into movimientos_inventario(producto_id, tipo, cantidad, motivo, referencia, usuario_id)
      values (prod.id, 'salida', cant, 'Venta', v_id::text, p_vendedor);
    v_subtotal := v_subtotal + precio * cant;
    v_costo := v_costo + prod.precio_compra * cant;
  end loop;

  if p_descuento > v_subtotal then raise exception 'Descuento mayor al subtotal'; end if;
  update ventas set subtotal = v_subtotal, descuento = p_descuento,
         total = v_subtotal - p_descuento, costo_total = v_costo where id = v_id;
  return v_id;
end $$;

create or replace function anular_venta(p_venta uuid, p_usuario uuid) returns void
language plpgsql security definer set search_path = public as $$
declare it record;
begin
  if (select estado from ventas where id = p_venta) <> 'completada' then
    raise exception 'La venta ya está anulada';
  end if;
  update ventas set estado = 'anulada' where id = p_venta;
  for it in select producto_id, cantidad from venta_items where venta_id = p_venta loop
    update productos set stock = stock + it.cantidad where id = it.producto_id;
    insert into movimientos_inventario(producto_id, tipo, cantidad, motivo, referencia, usuario_id)
      values (it.producto_id, 'entrada', it.cantidad, 'Anulación de venta', p_venta::text, p_usuario);
  end loop;
end $$;

create or replace function registrar_movimiento(
  p_producto uuid, p_tipo text, p_cantidad int, p_motivo text, p_usuario uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare actual int;
begin
  if p_tipo not in ('entrada','salida') then raise exception 'Tipo de movimiento no válido'; end if;
  select stock into actual from productos where id = p_producto for update;
  if not found then raise exception 'Producto no encontrado'; end if;
  if p_tipo = 'salida' and actual < p_cantidad then raise exception 'Stock insuficiente'; end if;
  update productos set stock = stock + case when p_tipo = 'entrada' then p_cantidad else -p_cantidad end
    where id = p_producto;
  insert into movimientos_inventario(producto_id, tipo, cantidad, motivo, usuario_id)
    values (p_producto, p_tipo, p_cantidad, p_motivo, p_usuario);
end $$;
revoke all on function registrar_movimiento(uuid, text, int, text, uuid) from public, anon, authenticated;

revoke all on function crear_venta(uuid, text, numeric, jsonb) from public, anon, authenticated;
revoke all on function anular_venta(uuid, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Funciones de agregación (solo las usa el servidor con la service role)
-- ----------------------------------------------------------------------------
create or replace function resumen_diario(p_desde date, p_hasta date)
returns table(dia date, ventas numeric, ganancia numeric, operaciones int, gastos numeric)
language sql stable security definer set search_path = public as $$
  with dias as (select generate_series(p_desde::timestamp, p_hasta::timestamp, interval '1 day')::date d),
  v as (select (creado_en at time zone 'America/Lima')::date d, sum(total) t, sum(total - costo_total) g, count(*) n
        from ventas where estado = 'completada'
          and (creado_en at time zone 'America/Lima')::date between p_desde and p_hasta group by 1),
  ga as (select fecha d, sum(importe) i from gastos where fecha between p_desde and p_hasta group by 1)
  select dias.d, coalesce(v.t,0), coalesce(v.g,0), coalesce(v.n,0)::int, coalesce(ga.i,0)
  from dias left join v on v.d = dias.d left join ga on ga.d = dias.d order by 1
$$;

create or replace function top_productos(p_desde date, p_hasta date, p_limite int default 5)
returns table(producto_id uuid, nombre text, unidades bigint, monto numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre, sum(i.cantidad), sum(i.cantidad * i.precio_unitario)
  from venta_items i join ventas v on v.id = i.venta_id join productos p on p.id = i.producto_id
  where v.estado = 'completada'
    and (v.creado_en at time zone 'America/Lima')::date between p_desde and p_hasta
  group by p.id, p.nombre order by 3 desc limit p_limite
$$;

create or replace function ranking_vendedores(p_desde date, p_hasta date)
returns table(vendedor_id uuid, nombre text, operaciones bigint, monto numeric)
language sql stable security definer set search_path = public as $$
  select pf.id, pf.nombre, count(v.id), coalesce(sum(v.total),0)
  from ventas v join perfiles pf on pf.id = v.vendedor_id
  where v.estado = 'completada'
    and (v.creado_en at time zone 'America/Lima')::date between p_desde and p_hasta
  group by pf.id, pf.nombre order by 4 desc
$$;

create or replace function ventas_acumuladas(p_desde date, p_hasta date, p_vendedor uuid default null)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(total),0) from ventas
  where estado = 'completada'
    and (creado_en at time zone 'America/Lima')::date between p_desde and p_hasta
    and (p_vendedor is null or vendedor_id = p_vendedor)
$$;

create or replace function resumen_asistencia_mensual(p_mes date)
returns table(colaborador_id uuid, nombre text, dias_asistidos int, tardanzas int, minutos_tardanza int,
              salidas_anticipadas int, minutos_salida_anticipada int, faltas int)
language sql stable security definer set search_path = public as $$
  with r as (
    select date_trunc('month', p_mes)::date as ini,
           least((date_trunc('month', p_mes) + interval '1 month - 1 day')::date,
                 (now() at time zone 'America/Lima')::date) as fin
  )
  select c.id, c.apellidos || ', ' || c.nombres,
    coalesce(sum((a.entrada is not null)::int), 0)::int,
    coalesce(sum((a.minutos_tardanza > 0)::int), 0)::int,
    coalesce(sum(a.minutos_tardanza), 0)::int,
    coalesce(sum((a.minutos_salida_anticipada > 0)::int), 0)::int,
    coalesce(sum(a.minutos_salida_anticipada), 0)::int,
    (select count(*) from r, generate_series(r.ini::timestamp, (r.fin - 1)::timestamp, interval '1 day') gs(d)
      where gs.d::date >= c.fecha_ingreso
        and extract(isodow from gs.d)::int = any (coalesce((select h.dias_laborables from horarios h where h.id = c.horario_id), '{1,2,3,4,5,6}'::int[]))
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

revoke all on function resumen_diario(date, date) from public, anon, authenticated;
revoke all on function top_productos(date, date, int) from public, anon, authenticated;
revoke all on function ranking_vendedores(date, date) from public, anon, authenticated;
revoke all on function ventas_acumuladas(date, date, uuid) from public, anon, authenticated;
revoke all on function resumen_asistencia_mensual(date) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Row Level Security
-- El servidor Next.js usa la service role (bypassa RLS) y valida roles por su
-- cuenta. Estas políticas protegen el acceso directo con la clave anónima.
-- ----------------------------------------------------------------------------
alter table perfiles               enable row level security;
alter table horarios               enable row level security;
alter table colaboradores          enable row level security;
alter table asistencias            enable row level security;
alter table ausencias              enable row level security;
alter table telegram_vinculos      enable row level security;
alter table telegram_logs          enable row level security;
alter table proveedores            enable row level security;
alter table productos              enable row level security;
alter table movimientos_inventario enable row level security;
alter table ventas                 enable row level security;
alter table venta_items            enable row level security;
alter table metas                  enable row level security;
alter table gastos                 enable row level security;
alter table auditoria              enable row level security;
alter table configuracion          enable row level security;

-- perfiles
create policy perfiles_self   on perfiles for select using (id = auth.uid());
create policy perfiles_staff  on perfiles for select using (rol_actual() in ('administrador','supervisor'));
create policy perfiles_admin  on perfiles for all    using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- horarios / colaboradores / asistencia / ausencias
create policy horarios_read   on horarios for select using (auth.uid() is not null);
create policy horarios_admin  on horarios for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

create policy colab_self      on colaboradores for select using (perfil_id = auth.uid());
create policy colab_staff     on colaboradores for select using (rol_actual() in ('administrador','supervisor'));
create policy colab_admin     on colaboradores for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

create policy asist_self      on asistencias for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));
create policy asist_staff     on asistencias for select using (rol_actual() in ('administrador','supervisor'));
create policy asist_admin     on asistencias for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

create policy ausen_self      on ausencias for select using (colaborador_id in (select id from colaboradores where perfil_id = auth.uid()));
create policy ausen_staff     on ausencias for select using (rol_actual() in ('administrador','supervisor'));
create policy ausen_admin     on ausencias for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- telegram: solo administrador
create policy tg_vinc_admin   on telegram_vinculos for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');
create policy tg_logs_admin   on telegram_logs for select using (rol_actual() = 'administrador');

-- inventario
create policy prov_read       on proveedores for select using (rol_actual() in ('administrador','supervisor'));
create policy prov_admin      on proveedores for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');
create policy prod_read       on productos for select using (auth.uid() is not null);
create policy prod_admin      on productos for all using (rol_actual() in ('administrador','supervisor')) with check (rol_actual() in ('administrador','supervisor'));
create policy mov_read        on movimientos_inventario for select using (rol_actual() in ('administrador','supervisor'));

-- ventas: colaborador solo ve las suyas
create policy ventas_self     on ventas for select using (vendedor_id = auth.uid());
create policy ventas_staff    on ventas for select using (rol_actual() in ('administrador','supervisor'));
create policy items_self      on venta_items for select using (venta_id in (select id from ventas where vendedor_id = auth.uid()));
create policy items_staff     on venta_items for select using (rol_actual() in ('administrador','supervisor'));

-- metas
create policy metas_read      on metas for select using (auth.uid() is not null and (vendedor_id is null or vendedor_id = auth.uid() or rol_actual() in ('administrador','supervisor')));
create policy metas_admin     on metas for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- gastos y auditoría: exclusivo administrador
create policy gastos_admin    on gastos for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');
create policy audit_admin     on auditoria for select using (rol_actual() = 'administrador');
create policy config_admin    on configuracion for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

-- ----------------------------------------------------------------------------
-- Datos mínimos (no ficticios): un horario base editable desde el sistema
-- ----------------------------------------------------------------------------
insert into horarios (nombre) values ('Horario general') on conflict (nombre) do nothing;

-- ----------------------------------------------------------------------------
-- PRIMER ADMINISTRADOR
-- 1) Authentication > Users > "Add user" (correo + contraseña, marcar auto-confirm).
-- 2) Ejecutar (reemplazando los valores):
--   insert into perfiles (id, usuario, email, nombre, rol)
--   select id, 'admin', email, 'Administrador', 'administrador'
--   from auth.users where email = 'TU_CORREO@dominio.com';
-- ----------------------------------------------------------------------------
