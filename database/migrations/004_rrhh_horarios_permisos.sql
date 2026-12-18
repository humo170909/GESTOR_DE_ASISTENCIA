-- ============================================================================
-- MIGRACIÓN 004 — Horarios por colaborador, tardanzas con justificación, permisos
-- ADITIVA e IDEMPOTENTE. No elimina tablas ni datos. Ejecutar en Supabase > SQL Editor.
--
-- Modelo de horarios: cada fila es una VERSIÓN inmutable (nunca se actualiza ni se borra);
-- el horario vigente de un día es la versión más reciente aplicable. Así el historial no se sobrescribe.
-- Los horarios NO se inventan: un colaborador sin versiones queda "pendiente de configuración".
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
  origen               text not null check (origen in ('colaborador','telegram','supervisor','administrador')),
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

-- Conversación pendiente del bot (p. ej. esperar el motivo de una tardanza)
create table if not exists telegram_estado (
  chat_id     bigint primary key,
  tipo        text not null check (tipo in ('motivo_tardanza')),
  referencia  uuid not null,
  expira_en   timestamptz not null,
  creado_en   timestamptz not null default now()
);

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

-- ----------------------------------------------------------------------------
-- Tolerancia (configurada por el administrador; null = pendiente, no se inventa)
-- ----------------------------------------------------------------------------
create or replace function tolerancia_actual() returns int
language sql stable security definer set search_path = public as $$
  select (valor->>'minutos')::int from configuracion where clave = 'tolerancia_tardanza'
$$;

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
  select * into s from asistencias where id = p_asistencia;
  if not found or s.colaborador_id <> p_colaborador then raise exception 'Registro de asistencia no encontrado'; end if;
  if s.minutos_tardanza <= 0 or s.hora_programada_entrada is null then raise exception 'La asistencia no registra tardanza'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indique el motivo de la tardanza (mínimo 5 caracteres)'; end if;
  if char_length(btrim(p_motivo)) > 500 then raise exception 'El motivo no puede superar 500 caracteres'; end if;
  if exists (select 1 from justificaciones_tardanza where asistencia_id = p_asistencia) then
    raise exception 'La tardanza ya tiene una justificación registrada';
  end if;
  select * into c from colaboradores where id = p_colaborador;

  if p_actor is null then
    -- Solo el bot (con identidad verificada por id de Telegram en el servidor)
    if p_origen <> 'telegram' then raise exception 'Usuario no autorizado'; end if;
    org := 'telegram';
  else
    a := _actor(p_actor);
    if c.perfil_id = a.id then org := 'colaborador';
    elsif a.rol = 'administrador' then org := 'administrador';
    elsif a.rol = 'supervisor' then org := 'supervisor';
    else raise exception 'Solo puede justificar sus propias tardanzas';
    end if;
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
                 (now() at time zone 'America/Lima')::date) as fin
  )
  select c.id, c.apellidos || ', ' || c.nombres,
    coalesce(sum((a.entrada is not null)::int), 0)::int,
    coalesce(sum((a.minutos_tardanza > 0)::int), 0)::int,
    coalesce(sum(a.minutos_tardanza), 0)::int,
    coalesce(sum((a.minutos_salida_anticipada > 0)::int), 0)::int,
    coalesce(sum(a.minutos_salida_anticipada), 0)::int,
    (select count(*) from r, generate_series(r.ini::timestamp, (r.fin - 1)::timestamp, interval '1 day') gs(d)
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
    'tolerancia_actual()', 'horario_efectivo(uuid,date)',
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
alter table telegram_estado          enable row level security;

revoke insert, update, delete on horarios_colaborador, justificaciones_tardanza, justificaciones_notas, solicitudes_permiso, telegram_estado from anon, authenticated;
revoke all on telegram_estado from anon, authenticated;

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

-- ----------------------------------------------------------------------------
-- No se inventan horarios: se desactiva la plantilla de ejemplo sembrada antes
-- (dato de ejemplo, no de usuarios). La tabla `horarios` y colaboradores.horario_id quedan
-- sin uso (candidatas a una limpieza futura con aprobación).
-- ----------------------------------------------------------------------------
update horarios set activo = false where nombre = 'Horario general' and activo;
