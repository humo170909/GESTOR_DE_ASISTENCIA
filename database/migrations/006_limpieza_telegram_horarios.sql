-- ============================================================================
-- MIGRACIÓN 006 — LIMPIEZA de objetos sin uso (Telegram de colaboradores y plantillas de horario)
-- ⚠ DESTRUCTIVA — NO EJECUTADA. Ejecutar solo con tu aprobación, después de 004 y 005.
--
-- Qué queda sin uso tras los cambios (verificado en el código y en tu base el 2026-12-18):
--   Tablas:   telegram_vinculos (0 filas), telegram_logs (0), telegram_estado (0),
--             horarios (1 fila: el "Horario general" de ejemplo que se sembró y ya está desactivado)
--   Columnas: colaboradores.horario_id, colaboradores.telegram_id, colaboradores.telegram_usuario
--   Función:  tolerancia_actual()  (la app lee la tolerancia directamente de `configuracion`)
--   Valores:  'telegram' como origen permitido en asistencias y justificaciones (ya no puede ocurrir)
--
-- NO toca: perfiles, auth.*, colaboradores (solo sus 3 columnas), asistencias, ausencias, horarios_colaborador,
--          justificaciones_*, solicitudes_permiso, registros_diarios, gastos, metas, auditoria, configuracion.
--
-- Seguridad: copia primero todo al esquema `respaldo_telegram_horarios` y es todo-o-nada (transacción).
-- Reversible: ver database/legacy/telegram_horarios_legacy.sql y la sección ROLLBACK al final.
-- ============================================================================

begin;

-- 1) RESPALDO (solo lectura posterior; inaccesible para anon/authenticated)
create schema if not exists respaldo_telegram_horarios;

do $$
declare t text;
begin
  foreach t in array array['horarios','telegram_vinculos','telegram_logs','telegram_estado'] loop
    if to_regclass('public.' || t) is not null then
      execute format('create table if not exists respaldo_telegram_horarios.%I as table public.%I', t, t);
    end if;
  end loop;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'colaboradores' and column_name = 'telegram_id') then
    execute 'create table if not exists respaldo_telegram_horarios.colaboradores_columnas as
             select id, horario_id, telegram_id, telegram_usuario from public.colaboradores';
  end if;
end $$;

revoke all on schema respaldo_telegram_horarios from anon, authenticated;
revoke all on all tables in schema respaldo_telegram_horarios from anon, authenticated;

-- 2) Valores 'telegram' que ya no existen (falla y revierte todo si hubiera filas con ese valor)
alter table asistencias drop constraint if exists asistencias_origen_check;
alter table asistencias add constraint asistencias_origen_check check (origen in ('web','manual'));
alter table justificaciones_tardanza drop constraint if exists justificaciones_tardanza_origen_check;
alter table justificaciones_tardanza add constraint justificaciones_tardanza_origen_check
  check (origen in ('colaborador','supervisor','administrador'));

-- 3) Tablas de Telegram (políticas e índices se eliminan con ellas)
drop table if exists public.telegram_estado;
drop table if exists public.telegram_logs;
drop table if exists public.telegram_vinculos;

-- 4) Columnas de colaboradores (la restricción unique de telegram_id se elimina con la columna)
alter table public.colaboradores drop column if exists telegram_id;
alter table public.colaboradores drop column if exists telegram_usuario;
alter table public.colaboradores drop column if exists horario_id;

-- 5) Plantillas de horario antiguas (reemplazadas por horarios_colaborador)
drop table if exists public.horarios;

-- 6) Función sin uso
drop function if exists public.tolerancia_actual();

commit;

-- ============================================================================
-- ROLLBACK (si fuera necesario restaurar):
--   1. Ejecutar database/legacy/telegram_horarios_legacy.sql (recrea tablas, columnas, función y restricciones).
--   2. Restaurar datos:
--        insert into public.horarios           select * from respaldo_telegram_horarios.horarios;
--        insert into public.telegram_vinculos  select * from respaldo_telegram_horarios.telegram_vinculos;
--        insert into public.telegram_logs      select * from respaldo_telegram_horarios.telegram_logs;
--        insert into public.telegram_estado    select * from respaldo_telegram_horarios.telegram_estado;
--        update public.colaboradores c set horario_id = r.horario_id, telegram_id = r.telegram_id,
--               telegram_usuario = r.telegram_usuario
--        from respaldo_telegram_horarios.colaboradores_columnas r where r.id = c.id;
--   3. (Opcional, cuando ya no necesites el respaldo)  drop schema respaldo_telegram_horarios cascade;
-- ============================================================================
