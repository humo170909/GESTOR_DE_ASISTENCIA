# KRD IMPORTACIONES S.A.C. — Sistema de Gestión (V2)

Next.js 16 · React 19 · TypeScript · Tailwind 4 · Supabase (PostgreSQL + Auth) · Recharts · Telegram Bot API.

## Puesta en marcha

1. **Base de datos**: crea un proyecto Supabase nuevo y ejecuta [database/schema.sql](database/schema.sql) en el SQL Editor.
2. **Primer administrador**: en Authentication > Users crea un usuario (auto-confirm) y ejecuta el `insert into perfiles ...` que está al final del schema.
3. **Variables**: copia `.env.example` a `.env.local` y completa los valores (solo servidor; nada llega al navegador).
4. `npm run dev` → http://localhost:3000

## Qué hace el sistema

Control diario de **ingresos por medio de pago** (Yape tienda, Yape virtual, Plin, tarjeta, efectivo), **gastos**, **cierre diario** (saldo = ingresos − gastos), asistencia en la plataforma y administración. No hay ventas por producto ni inventario.

## Base de datos

- Instalación nueva: [database/schema.sql](database/schema.sql) (esquema completo v2).
- Base existente (con ventas/inventario): ejecutar [database/migrations/002_registro_diario.sql](database/migrations/002_registro_diario.sql) (aditiva, idempotente).
- Limpieza de ventas/inventario: [003_limpieza_ventas_inventario.sql](database/migrations/003_limpieza_ventas_inventario.sql) — **destructiva, solo con aprobación**; hace respaldo previo y es reversible ([legacy/](database/legacy/)).
- Diagnóstico de solo lectura: `node --env-file=.env.local scripts/diagnostico-db.mjs` y [database/diagnostico.sql](database/diagnostico.sql).

## Roles (validados en el servidor Y en la base de datos)

| Módulo | Administrador | Supervisor | Colaborador |
|---|:-:|:-:|:-:|
| Dashboard, Reportes, Auditoría, Usuarios, Configuración (incluye metas) | ✔ | — | — |
| Registro diario (ingresos, gastos, cierre) | todos los supervisores; modifica, anula y reabre con motivo | solo lo propio; no edita tras el cierre | — |
| Colaboradores, Control de tardanzas | ✔ | — | — |
| Asistencia | ✔ | — | marca la propia |

Toda escritura financiera pasa por funciones SQL (`guardar_ingresos`, `registrar_gasto`, `cerrar_registro`, `reabrir_registro`, `anular_*`…) que verifican el rol del actor, aplican las reglas de cierre y registran valor anterior/nuevo/motivo en la auditoría. Los registros financieros no se eliminan: solo se anulan.

## Telegram: dos bots simultáneos (solo avisos)

La **asistencia se registra únicamente en la plataforma**. Telegram solo envía avisos; los colaboradores no usan el bot.

**Configuración → Integraciones de Telegram** (solo administrador): dos tarjetas independientes (Bot 1 y Bot 2), cada una con nombre, token API, Chat ID, activo/inactivo, estado de conexión, *Guardar/Actualizar*, *Probar conexión* y *Detectar Chat ID*. Ambos bots reciben **los mismos avisos**, en paralelo e independientemente (si uno falla, el otro igual recibe).

Avisos (solo estos): entrada y salida de colaboradores, entrada y salida de la supervisora, y la presentación del registro diario (cierre de ingresos y gastos). Guardar ingresos o registrar un gasto, por sí solos, no envían aviso. Ningún otro módulo envía avisos.

**Seguridad de los tokens**
- Se guardan **cifrados (AES-256-GCM)** en la tabla `configuracion`; la clave es independiente: variable de entorno `TELEGRAM_ENCRYPTION_KEY` (32 bytes hex; `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Debe existir también en el servidor de producción; si se pierde o cambia hay que volver a ingresar los tokens.
- Solo el servidor los descifra. La interfaz recibe únicamente una versión enmascarada (`1234••••••••abcd`); nunca hay `NEXT_PUBLIC`, ni localStorage, ni tokens en logs, auditoría o respuestas de error.
- Cambiar tokens o Chat ID no requiere editar código ni ejecutar SQL.

Cómo conectar un bot: créalo con @BotFather → pega el token → escríbele `/start` en Telegram → **Detectar Chat ID** → activa la integración → **Probar conexión**.

Las tablas `telegram_vinculos`, `telegram_logs` y `telegram_estado` ya no se usan (la migración [006](database/migrations/006_limpieza_telegram_horarios.sql) las elimina con respaldo).

## Recursos humanos: horarios, tardanzas y permisos

Migración: [004_rrhh_horarios_permisos.sql](database/migrations/004_rrhh_horarios_permisos.sql) (aditiva e idempotente; ya incluida en `schema.sql`).

- **Horarios por colaborador** (módulo *Horarios*): cada cambio es una **versión nueva** (nada se sobrescribe). Admite horario regular desde una fecha, excepción de un solo día y día de descanso. Sin versiones el colaborador queda como *«Horario pendiente de configuración»* y no se calculan tardanzas ni faltas. Modificar un horario exige modal de confirmación con motivo (≥ 5 caracteres) y queda en auditoría con horario anterior y nuevo.
- **Tardanza** = minutos de ingreso después de *hora programada + tolerancia* (08:00, tolerancia 5, ingreso 08:17 → 12 min). La tolerancia la fija el administrador en *Configuración*; mientras no exista, no se evalúa puntualidad.
- **Justificación de tardanza**: modal al marcar entrada (web) o respuesta del colaborador al bot de Telegram. Es independiente de la tardanza (no la elimina). Estados de revisión: pendiente / revisada / observada. La supervisora hace seguimiento (notas); el administrador revisa y modifica con auditoría.
- **Permisos**: la supervisora o el administrador crean la solicitud (con sustento adjunto opcional); solo el administrador resuelve (aprobar / observar / rechazar, y goce «por definir» por defecto); ambos registran la **constancia de comunicación**. Un permiso aprobado de día(s) completo(s) evita marcar falta.
- Roles: la supervisora gestiona horarios, tardanzas (justificaciones), permisos y registro diario; no accede a usuarios, configuración, auditoría, reportes ni dashboard. Todo se valida también en la base de datos.

## Seguridad, rendimiento y auditoría
Informe completo: [docs/AUDITORIA_SEGURIDAD.md](docs/AUDITORIA_SEGURIDAD.md) (veredicto: apto con observaciones).

- **Migración 007** (`database/migrations/007_endurecimiento_seguridad.sql`): limitador y bloqueo progresivo, auditoría inmutable, `search_path` seguro, índices. Ya incluida en `database/schema.sql`.
- **Migración 008** (`database/migrations/008_faltas_ultimo_dia.sql`): el resumen mensual (reportes Excel/PDF) cuenta también la falta del último día en meses cerrados. Solo reemplaza una función de lectura; ya incluida en `database/schema.sql`.
- **Migración 009** (`database/migrations/009_modificaciones_auditadas.sql`): modificación de asistencias con motivo y auditoría en una sola transacción, rol y colaborador afectado en la auditoría, y sin escritura directa en las tablas sensibles. **Ejecútala en Supabase antes de publicar esta versión**; sin ella no se puede modificar la asistencia. Ya incluida en `database/schema.sql`.
- **Variables**: `TELEGRAM_ENCRYPTION_KEY` (32 bytes hex, obligatoria para guardar bots) y `TRUSTED_PROXY_HOPS` (nº de proxies de confianza delante de la app; ver `.env.example`).
- **Verificación externa**: `node scripts/smoke-seguridad.mjs https://su-dominio` (cabeceras, rutas, acceso anónimo a Supabase, secretos en el bundle).
- **Auditoría de la base**: ejecutar `database/auditoria_seguridad.sql` (solo lectura) en el SQL Editor.
- **Respaldo**: `node --env-file=.env.local scripts/respaldo-db.mjs` (exporta todas las tablas a `respaldo/`, solo lectura). Prográmelo; el plan gratuito de Supabase no tiene recuperación a un punto en el tiempo.
- **Antes de publicar**: HTTPS, WAF/CDN contra DDoS, ajustes de Supabase Auth, crear el administrador de inmediato (`/instalacion` está abierta hasta entonces).

## Publicación: GitHub + Vercel

### Antes de subir a GitHub
- El repositorio debe ser **privado**. `.gitignore` excluye `.env*`, `data/`, `respaldo/`, `.next/` y `node_modules/`; `.env.example` (sin valores reales) se versiona con `git add -f .env.example`.
- Comprueba con `git status` que no aparece ningún `.env`, `data/` ni `respaldo/` antes de cada commit.
- Si alguna vez se subió una clave por error: **rótala** (Supabase: Settings → API; Telegram: /revoke en @BotFather; `TELEGRAM_ENCRYPTION_KEY`: ver «Rotación» abajo), no basta con borrar el archivo.

### Despliegue en Vercel
1. *Add New → Project* → importa el repositorio. Framework: **Next.js** (autodetectado). Install: `npm install`. Build: `npm run build`. Output: por defecto.
2. *Settings → Environment Variables* (entorno Production, y Preview si usas staging):

| Variable | Valor |
|---|---|
| `SUPABASE_URL` | URL del proyecto Supabase |
| `SUPABASE_ANON_KEY` | clave anon/publishable |
| `SUPABASE_SERVICE_ROLE_KEY` | clave service_role (solo servidor; **no** marcar como pública) |
| `APP_URL` | URL pública, p. ej. `https://tu-dominio.com` (enlaces de recuperación) |
| `TELEGRAM_ENCRYPTION_KEY` | 64 caracteres hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `TRUSTED_PROXY_HOPS` | `1` (Vercel) |

   Los dos bots **no** llevan variables: token y Chat ID se cargan desde *Configuración → Integraciones de Telegram* y quedan cifrados (AES-256-GCM) en la base. No hay webhooks: los bots solo envían mensajes.
3. En Vercel el disco es de solo lectura: la configuración **debe** venir de variables de entorno (el asistente `/instalacion` no puede guardarla en archivo).
4. Aplica en Supabase (SQL Editor) `database/schema.sql` o las migraciones `database/migrations/` en orden, **antes** del primer despliegue.
5. Tras desplegar: abre `/instalacion` y crea de inmediato el administrador (hasta entonces la ruta está abierta). Después ejecuta `database/auditoria_seguridad.sql` (solo lectura) y revisa cada resultado.
6. Autenticación en Supabase: añade el dominio de Vercel en *Auth → URL Configuration* (Site URL y Redirect URLs).
7. Protección contra abuso/DDoS: el código limita peticiones, pero **no** sustituye al firewall de la plataforma. Activa y revisa *Vercel Firewall / Attack Challenge Mode* según tu plan.

### Respaldo
`node scripts/respaldo-db.mjs` (con las variables de entorno cargadas) exporta las tablas a `respaldo/` (ignorada por git). Prográmalo (tarea programada) y guarda las copias fuera del repositorio. Los respaldos contienen datos personales: trátalos como confidenciales.

### Reversión
- **Código:** en Vercel → *Deployments* → despliegue anterior → *Promote to Production* (instantáneo, sin tocar la base).
- **Base de datos:** las migraciones no son reversibles automáticamente; restaura desde el respaldo o desde los backups de Supabase. No ejecutes `DROP`/`TRUNCATE` sin respaldo previo.
- **Rotación de `TELEGRAM_ENCRYPTION_KEY`:** los tokens guardados dejan de poder descifrarse; tras cambiar la clave, vuelve a introducir el token de cada bot en la plataforma.
