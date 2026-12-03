# Copias de seguridad y portabilidad

El plan Free de Supabase **no incluye copias automáticas** (verificado 2026-12-03, ver
`docs/COSTS.md`). Las copias son responsabilidad nuestra. Una copia que nunca se ha restaurado
no cuenta como copia.

## Estrategia
| Qué | Cómo | Frecuencia | Dónde se guarda |
|---|---|---|---|
| Copia completa de la base de datos | `pg_dump` vía Supabase CLI (abajo) | **Semanal** y antes de cada migración en producción | Ordenador del propietario + una segunda ubicación privada (disco externo o nube personal cifrada). **Nunca** en el repositorio |
| Exportación por restaurante (JSON versionado, CSV) | Desde la app (fase 9: pantalla *Copias y exportaciones*, solo admin) | Mensual / cuando se quiera | Igual |

Las copias contienen datos personales de empleados (nombres, correos): trátalas como
confidenciales.

## Copia manual con Supabase CLI (sin Docker)
Necesita la contraseña de la base de datos (gestor de contraseñas).
```bash
npx supabase login
```
```bash
npx supabase link --project-ref TU_PROJECT_REF
```
```bash
npx supabase db dump --linked -f backups/kitchflow-schema-AAAA-MM-DD.sql
```
```bash
npx supabase db dump --linked --data-only -f backups/kitchflow-data-AAAA-MM-DD.sql
```
```bash
npx supabase db dump --linked --role-only -f backups/kitchflow-roles-AAAA-MM-DD.sql
```
`backups/` está en `.gitignore`. Copia la carpeta a tu segunda ubicación.

> Nota: `db dump` exporta los esquemas propios (`public`, `private`…). Las cuentas de usuario
> viven en `auth.users`, gestionado por Supabase; para una restauración en otro proveedor, los
> usuarios tendrían que volver a crearse (por invitación) o migrarse con la herramienta de
> exportación de Auth.

## Restauración (probar en el proyecto de PRUEBAS)
1. Proyecto vacío de pruebas (o restablecido) con migraciones aplicadas.
2. *SQL Editor* o `psql` con la cadena de conexión del proyecto de pruebas:
   ```bash
   psql "CADENA_DE_CONEXION_PRUEBAS" -f backups/kitchflow-data-AAAA-MM-DD.sql
   ```
3. Verificar: iniciar sesión, ver restaurantes, equipo y registros.
4. Anotar fecha y resultado en la tabla de abajo.

## Copias automáticas gratuitas (evaluado)
GitHub Actions podría ejecutar `pg_dump` semanalmente, pero obligaría a guardar la contraseña de
la base de datos como secreto en GitHub y a almacenar datos personales como artefactos en GitHub.
**Decisión actual: procedimiento manual semanal** (5 minutos). Reevaluar si el propietario
prefiere automatizarlo cifrando el volcado con una clave que solo él tenga.

## Cambio de proveedor
La base de datos es PostgreSQL estándar y las migraciones son SQL portable. Dependencias de
Supabase: `auth.users`/`auth.uid()` (identidad), PostgREST (API) y Edge Functions (Deno). Para
migrar: Postgres gestionado + PostgREST + un servicio de autenticación compatible con JWT, o
adaptar el cliente. Documentar en `docs/DECISIONS.md` si llega el caso.

## Registro de restauraciones probadas
| Fecha | Copia | Entorno | Resultado |
|---|---|---|---|
| — | Pendiente: primera prueba cuando exista el proyecto de pruebas | — | — |
