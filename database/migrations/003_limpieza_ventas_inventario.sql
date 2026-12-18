-- ============================================================================
-- MIGRACIÓN 003 — LIMPIEZA DE VENTAS E INVENTARIO   ⚠ DESTRUCTIVA — NO EJECUTADA
-- Requiere aprobación explícita. NO ejecutar antes de:
--   1) ejecutar 002_registro_diario.sql y comprobar que el sistema nuevo funciona;
--   2) revisar el diagnóstico (todas las tablas candidatas tenían 0 filas al 2026-12-17);
--   3) tener el respaldo local (carpeta respaldo/ creada por scripts/diagnostico-db.mjs).
--
-- Qué hace: copia las tablas candidatas a un esquema de respaldo y luego las elimina.
-- Reversible: ver database/legacy/ventas_inventario_legacy.sql (DDL original) y
-- la sección ROLLBACK al final de este archivo.
--
-- NO toca: perfiles, auth.*, colaboradores, horarios, asistencias, ausencias, telegram_*,
-- auditoria, configuracion, metas, gastos, registros_diarios.
-- ============================================================================

begin;

-- 1) RESPALDO (copia de datos; los datos se conservan en el esquema respaldo_ventas_inventario)
create schema if not exists respaldo_ventas_inventario;
create table respaldo_ventas_inventario.proveedores             as table public.proveedores;
create table respaldo_ventas_inventario.productos               as table public.productos;
create table respaldo_ventas_inventario.movimientos_inventario  as table public.movimientos_inventario;
create table respaldo_ventas_inventario.ventas                  as table public.ventas;
create table respaldo_ventas_inventario.venta_items             as table public.venta_items;
-- Solo el servidor (service role / postgres) debe poder leer el respaldo:
revoke all on schema respaldo_ventas_inventario from anon, authenticated;
revoke all on all tables in schema respaldo_ventas_inventario from anon, authenticated;

-- 2) FUNCIONES que dependen de ventas / inventario
drop function if exists public.crear_venta(uuid, text, numeric, jsonb);
drop function if exists public.anular_venta(uuid, uuid);
drop function if exists public.registrar_movimiento(uuid, text, int, text, uuid);
drop function if exists public.top_productos(date, date, int);
drop function if exists public.ranking_vendedores(date, date);
drop function if exists public.ventas_acumuladas(date, date, uuid);
drop function if exists public.resumen_diario(date, date);

-- 3) TABLAS (orden por dependencias; sus políticas RLS e índices se eliminan con ellas)
drop table if exists public.venta_items;
drop table if exists public.ventas;
drop table if exists public.movimientos_inventario;
drop table if exists public.productos;
drop table if exists public.proveedores;

-- 4) SECUENCIA del código de venta
drop sequence if exists public.venta_codigo_seq;

commit;

-- ============================================================================
-- ROLLBACK (si fuera necesario restaurar):
--   1. Ejecutar database/legacy/ventas_inventario_legacy.sql (recrea tablas y funciones vacías).
--   2. Restaurar datos desde el respaldo:
--        insert into public.proveedores            select * from respaldo_ventas_inventario.proveedores;
--        insert into public.productos              select * from respaldo_ventas_inventario.productos;
--        insert into public.movimientos_inventario select * from respaldo_ventas_inventario.movimientos_inventario;
--        insert into public.ventas                 select * from respaldo_ventas_inventario.ventas;
--        insert into public.venta_items            select * from respaldo_ventas_inventario.venta_items;
--   3. (Opcional) drop schema respaldo_ventas_inventario cascade;
-- ============================================================================
