-- ============================================================================
-- MIGRACIÓN 008 — Faltas del último día en meses ya cerrados
-- Solo reemplaza una función de LECTURA. No modifica ni elimina datos. Ejecutar en Supabase > SQL Editor.
--
-- Problema: resumen_asistencia_mensual contaba las faltas hasta "fin de mes - 1" también en meses pasados,
-- por lo que la inasistencia del último día del mes nunca aparecía (afecta al reporte Excel/PDF).
-- Ahora cuenta hasta el menor entre el último día del mes y AYER, igual que Control de tardanzas.
-- ============================================================================
create or replace function resumen_asistencia_mensual(p_mes date)
returns table(colaborador_id uuid, nombre text, dias_asistidos int, tardanzas int, minutos_tardanza int,
              salidas_anticipadas int, minutos_salida_anticipada int, faltas int)
language sql stable security definer set search_path = public, pg_temp as $$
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

revoke all on function resumen_asistencia_mensual(date) from public, anon, authenticated;
