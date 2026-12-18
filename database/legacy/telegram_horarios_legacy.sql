-- ============================================================================
-- DDL ORIGINAL de los objetos eliminados por la migración 006 (archivado para poder revertirla).
-- El sistema actual NO usa estos objetos. Ejecutar solo para restaurar.
-- ============================================================================

create table if not exists horarios (
  id               uuid primary key default gen_random_uuid(),
  nombre           text not null unique,
  hora_entrada     time not null default '08:00',
  hora_salida      time not null default '17:00',
  tolerancia_min   int  not null default 5 check (tolerancia_min >= 0),
  dias_laborables  int[] not null default '{1,2,3,4,5,6}',
  activo           boolean not null default true
);

alter table colaboradores add column if not exists horario_id       uuid references horarios(id);
alter table colaboradores add column if not exists telegram_id      bigint unique;
alter table colaboradores add column if not exists telegram_usuario text;

create table if not exists telegram_vinculos (
  id              uuid primary key default gen_random_uuid(),
  colaborador_id  uuid not null references colaboradores(id) on delete cascade,
  codigo_hash     text not null unique,
  expira_en       timestamptz not null,
  usado_en        timestamptz,
  creado_por      uuid references perfiles(id),
  creado_en       timestamptz not null default now()
);

create table if not exists telegram_logs (
  id              bigint generated always as identity primary key,
  update_id       bigint unique,
  chat_id         bigint,
  colaborador_id  uuid references colaboradores(id) on delete set null,
  comando         text,
  resultado       text,
  creado_en       timestamptz not null default now()
);

create table if not exists telegram_estado (
  chat_id     bigint primary key,
  tipo        text not null check (tipo in ('motivo_tardanza')),
  referencia  uuid not null,
  expira_en   timestamptz not null,
  creado_en   timestamptz not null default now()
);

alter table horarios          enable row level security;
alter table telegram_vinculos enable row level security;
alter table telegram_logs     enable row level security;
alter table telegram_estado   enable row level security;

create policy horarios_read  on horarios for select using (auth.uid() is not null);
create policy horarios_admin on horarios for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');
create policy tg_vinc_admin  on telegram_vinculos for all using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');
create policy tg_logs_admin  on telegram_logs for select using (rol_actual() = 'administrador');
revoke all on telegram_estado from anon, authenticated;

create or replace function tolerancia_actual() returns int
language sql stable security definer set search_path = public as $$
  select (valor->>'minutos')::int from configuracion where clave = 'tolerancia_tardanza'
$$;
revoke all on function tolerancia_actual() from public, anon, authenticated;

alter table asistencias drop constraint if exists asistencias_origen_check;
alter table asistencias add constraint asistencias_origen_check check (origen in ('telegram','web','manual'));
alter table justificaciones_tardanza drop constraint if exists justificaciones_tardanza_origen_check;
alter table justificaciones_tardanza add constraint justificaciones_tardanza_origen_check
  check (origen in ('colaborador','telegram','supervisor','administrador'));
