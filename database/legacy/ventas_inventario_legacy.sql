-- ============================================================================
-- DDL ORIGINAL de ventas e inventario (archivado para poder revertir la migración 003).
-- El sistema actual NO usa estas tablas. Ejecutar solo para restaurar.
-- ============================================================================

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

create sequence if not exists venta_codigo_seq;

create table if not exists ventas (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique default ('V-' || lpad(nextval('venta_codigo_seq')::text, 6, '0')),
  vendedor_id   uuid not null references perfiles(id),
  metodo_pago   text not null check (metodo_pago in ('efectivo','yape','plin','transferencia','tarjeta')),
  subtotal      numeric(12,2) not null check (subtotal >= 0),
  descuento     numeric(12,2) not null default 0 check (descuento >= 0),
  total         numeric(12,2) not null check (total >= 0),
  costo_total   numeric(12,2) not null default 0,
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

alter table proveedores            enable row level security;
alter table productos              enable row level security;
alter table movimientos_inventario enable row level security;
alter table ventas                 enable row level security;
alter table venta_items            enable row level security;

create policy prov_read   on proveedores for select using (rol_actual() in ('administrador','supervisor'));
create policy prov_admin  on proveedores for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');
create policy prod_read   on productos for select using (auth.uid() is not null);
create policy prod_admin  on productos for all using (rol_actual() in ('administrador','supervisor')) with check (rol_actual() in ('administrador','supervisor'));
create policy mov_read    on movimientos_inventario for select using (rol_actual() in ('administrador','supervisor'));
create policy ventas_self on ventas for select using (vendedor_id = auth.uid());
create policy ventas_staff on ventas for select using (rol_actual() in ('administrador','supervisor'));
create policy items_self  on venta_items for select using (venta_id in (select id from ventas where vendedor_id = auth.uid()));
create policy items_staff on venta_items for select using (rol_actual() in ('administrador','supervisor'));

-- (Las funciones crear_venta, anular_venta, registrar_movimiento, top_productos, ranking_vendedores,
--  ventas_acumuladas y resumen_diario están en el historial de git / la versión anterior de database/schema.sql.)
