# Copias de seguridad y portabilidad

El plan Free de Supabase **no incluye copias automáticas** (verificado 2026-12-03, ver
`docs/COSTS.md`). Las copias son responsabilidad nuestra. **Una copia que nunca se ha restaurado
no cuenta como copia.**

## Estrategia (decidida por el propietario el 2026-12-05)
| Qué | Cómo | Frecuencia | Dónde queda |
|---|---|---|---|
| **Copia completa de la base de datos** (todos los restaurantes, cuentas e historial) | GitHub Actions en un repositorio **privado** aparte (`kitchflow-backups`), **cifrada** con una clave que solo tiene el propietario | **Automática, cada lunes** (y a mano cuando quieras, p. ej. antes de una migración) | GitHub guarda las 13 últimas (90 días) cifradas; una al mes se descarga al ordenador y a una segunda ubicación |
| **Comprobación de restauración** | `npm run backup:check` en el ordenador: descifra la copia, comprueba sus huellas, la restaura en una base de datos temporal con todas las migraciones y compara cada tabla con el manifiesto (filas, tablas, migraciones) y las referencias | **Mensual** (y siempre que se cambie algo de las copias) | Nada: la base temporal desaparece al terminar |
| **Copia del restaurante** (JSON con huella) y **hojas de cálculo** (ZIP de CSV) | En la app: *Más → Copias y datos* (solo admin) | Cuando quieras (p. ej. al cerrar el mes) | Donde la guardes tú (fuera del móvil) |

Por qué así:
- El repositorio de la app es **público**: allí nunca va una copia, ni cifrada.
- GitHub solo ve archivos cifrados con *age* (estándar abierto). La clave privada no está en
  GitHub, ni en Supabase, ni en el código: sin ella nadie puede abrirlos, tampoco nosotros.
- La tarea no ejecuta código del repositorio: solo `pg_dump` (PostgreSQL 17) y `age` de Ubuntu,
  y una acción oficial de GitHub fijada a una versión concreta. Así, aunque alguien tocara el
  código de la app, no podría leer la contraseña de la base de datos ni los datos.
- La contraseña de la base de datos se guarda como *secreto* de GitHub (cifrado, no se muestra
  en los registros). Durante la copia va a un archivo temporal que solo puede leer la tarea y se
  borra al terminar; nunca aparece en la línea de órdenes de `pg_dump`.
- **Una sola instantánea**: datos, cuentas y lista de migraciones salen de un único `pg_dump`, así
  que siempre encajan entre sí aunque alguien esté usando la app durante la copia.
- `manifest.json` dice qué se volcó: cada tabla (también las vacías) con su número de filas, las
  migraciones aplicadas y la huella SHA-256 de cada archivo. La comprobación exige que todo
  coincida: una copia a la que le faltara una tabla entera no pasa.
- Coste: 0 €. El repositorio privado usa ~5 min de Actions a la semana (2.000 min/mes gratis) y
  pocos MB de almacenamiento (500 MB gratis).

Las copias contienen datos personales del equipo (nombres, correos de las cuentas, *hash* de las
contraseñas): trátalas como confidenciales.

## Puesta en marcha (una vez, ~20 minutos)

### 1. Crear tu clave de las copias (en el ordenador)
En la carpeta de KitchFlow:
```powershell
npm run backup:keygen
```
Crea `kitchflow-backup-key.txt` en tu carpeta de usuario y muestra la **clave pública**
(`age1…`).
- Copia el contenido del archivo en tu **gestor de contraseñas** (y otra copia en un lugar
  seguro fuera del ordenador, p. ej. un USB guardado).
- **Si pierdes esta clave, las copias no se pueden abrir.** Nunca la subas a GitHub.

### 2. Crear el repositorio privado
GitHub → **New repository** → nombre `kitchflow-backups` → **Private** → *Create repository*.

### 3. Añadir la tarea semanal
En `kitchflow-backups`: **Add file → Create new file**.
- Nombre del archivo: `.github/workflows/backup.yml`
- Contenido: copia entero el archivo `ops/backup-repo/.github/workflows/backup.yml` de este
  repositorio.
- **Commit changes**.

### 4. Conseguir la cadena de conexión de la base de datos
Supabase → tu proyecto → botón **Connect** (arriba) → pestaña *Connection string* →
**Session pooler** → copia la URI. Es como:
```
postgresql://postgres.TU_REF:[YOUR-PASSWORD]@aws-1-eu-west-1.pooler.supabase.com:5432/postgres
```
- Sustituye `[YOUR-PASSWORD]` por la contraseña de la base de datos. Si no la tienes:
  *Project Settings → Database → Reset database password* (no afecta a la app ni a las cuentas;
  solo a conexiones directas a la base de datos).
- Añade `?sslmode=require` al final.

### 5. Guardar el secreto y la clave pública en GitHub
En `kitchflow-backups` → **Settings → Secrets and variables → Actions**:
- Pestaña **Secrets** → *New repository secret* → nombre `SUPABASE_DB_URL`, valor: la URI del
  paso 4.
- Pestaña **Variables** → *New repository variable* → nombre `BACKUP_AGE_RECIPIENT`, valor: la
  clave pública `age1…` del paso 1.

### 6. Primera copia y primera comprobación
1. `kitchflow-backups` → **Actions** → *Copia semanal* → **Run workflow**. Espera el ✓ verde
   (2–4 min). Si sale ✗, abre el paso en rojo: el mensaje dice qué falta.
2. Abre la ejecución → *Artifacts* → descarga `kitchflow-copia-N` y descomprímelo (contiene
   `data.sql.gz.age`, `auth.sql.gz.age`, `schema.sql.gz.age` y `manifest.json`).
3. Compruébala:
   ```powershell
   npm run backup:check -- "C:\ruta\kitchflow-copia-N" --key "$HOME\kitchflow-backup-key.txt"
   ```
   Debe terminar con **✓ RESTAURACIÓN CORRECTA** y mostrar restaurantes, productos, etc. Si
   dice que la copia es de una versión más nueva, actualiza la carpeta de KitchFlow
   (`git pull`) y repite.
4. Anótalo en el registro de abajo.

GitHub te avisa por correo si una copia semanal falla.

## Rutina
- **Cada lunes**: automática. No hay que hacer nada.
- **Una vez al mes** (5 min): descarga la última copia (paso 6.2), pasa `npm run backup:check`
  y guarda la carpeta en el ordenador **y** en una segunda ubicación (disco externo o nube
  personal). Las copias de GitHub caducan a los 90 días.
- **Antes de aplicar una migración en producción**: *Run workflow* a mano y espera el ✓.
- **Si cambias la contraseña de la base de datos**: actualiza el secreto `SUPABASE_DB_URL`.

## Restauración real (emergencia)
Para recuperar la base de datos tras una pérdida de datos. Requiere el cliente de PostgreSQL 17
en el ordenador (gratis: instalador de PostgreSQL para Windows de EDB, marcando solo
*Command Line Tools*). **Nunca restaures encima de la base de datos en uso**: los datos se
duplicarían o chocarían.

1. Decide el destino: un proyecto de Supabase **nuevo y vacío** (o el mismo proyecto si se ha
   perdido todo y está vacío). Haz antes una copia del estado actual si queda algo.
2. Aplica las migraciones al destino:
   ```powershell
   npx supabase link --project-ref REF_DEL_DESTINO
   ```
   ```powershell
   npx supabase db push
   ```
3. Descifra la copia (deja `data.sql` y `auth.sql` en la carpeta; borra esos archivos al
   terminar, no están cifrados):
   ```powershell
   npm run backup:check -- "C:\ruta\copia" --key "$HOME\kitchflow-backup-key.txt" --write-sql
   ```
4. Carga primero las cuentas y después los datos, con disparadores desactivados mientras se
   cargan (igual que hace la comprobación):
   ```powershell
   psql "CADENA_DEL_DESTINO" -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica" -f "C:\ruta\copia\auth.sql"
   ```
   ```powershell
   psql "CADENA_DEL_DESTINO" -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica" -f "C:\ruta\copia\data.sql"
   ```
5. Si es un proyecto nuevo, cambia en Cloudflare Pages `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_ANON_KEY`, y despliega las Edge Functions (`docs/DEPLOYMENT.md`).
6. Comprueba: iniciar sesión con una cuenta real, ver restaurantes, inventario e historial.

> Estado: este procedimiento de emergencia **no se ha ejecutado contra un proyecto de Supabase
> real** (el propietario prefirió no crear un segundo proyecto). Lo que sí se prueba es que el
> contenido de las copias se restaura completo y coherente sobre las migraciones actuales
> (`npm run backup:check` y la prueba automática `supabase/tests/backup-restore.test.ts`).

## Copia del restaurante desde la app
*Más → Copias y datos* (admin):
- **Descargar copia completa**: un `.json` con todos los datos operativos del restaurante, en
  una sola lectura coherente (formato `kitchflow.restaurant`, versión 1) y una huella SHA-256.
  Queda registrada en la auditoría. No incluye códigos de invitación ni de reseteo, ni correos
  del equipo (solo nombre y rol), ni avisos o favoritos personales.
- **Descargar hojas de cálculo**: un `.zip` con un CSV por módulo (inventario, movimientos,
  proveedores, pedidos, recetas, checklists, elaboraciones, temperaturas, incidencias, lotes,
  mermas, horarios), con nombres en vez de códigos internos y horas del restaurante. Las celdas
  que una hoja de cálculo ejecutaría como fórmula se neutralizan.
- **Historial** (para las dos descargas): 3 meses, 1 año (por defecto) o todo. El catálogo, las
  recetas, el equipo y la configuración van siempre completos; los registros con fecha
  (movimientos de inventario, checklists, elaboraciones, temperaturas, acciones correctoras,
  incidencias, eventos de lotes, mermas y auditoría) desde ese día, en la hora del restaurante. El
  archivo lo indica (`history_from`) y la comprobación lo muestra. Con un año de uso intenso los
  movimientos son ~30 MB: por eso no es «todo» por defecto. La copia semanal de la base de datos
  siempre lo guarda todo.
- **Comprobar una copia**: lee un `.json` en el propio dispositivo y dice si está completo y sin
  cambios (la huella no coincide si el archivo se ha dañado o editado), con el número de
  registros de cada parte y desde cuándo incluye historial.

Sirve para conservar y consultar los datos de un restaurante y para llevárselos a otro sistema.
No sustituye a la copia completa: no se puede «subir» de vuelta a la app.

## Importar productos y proveedores
*Más → Copias y datos → Importar* (admin y jefe de cocina): CSV de Excel, Numbers, Google
Sheets o LibreOffice (`;`, `,` o tabulador; UTF-8). Hay plantilla descargable en español e
italiano. Máximo 500 filas y 1 MB por archivo.
- La vista previa la calcula el servidor con las mismas reglas que la importación: nuevos, ya
  existentes (mismo nombre: no se tocan) y filas con errores explicados.
- Si hay una sola fila con errores no se importa nada. Reintentar no duplica (identificador de
  operación).
- Se importa exactamente lo que mostró la vista previa: si el catálogo cambia entre la vista
  previa y la confirmación (alguien archiva un producto, renombra una unidad…), no se importa
  nada y se pide elegir el archivo otra vez.

## Cambio de proveedor
La base de datos es PostgreSQL estándar y las migraciones son SQL portable. Dependencias de
Supabase: `auth.users`/`auth.uid()` (identidad), PostgREST (API) y Edge Functions (Deno). Para
migrar: Postgres gestionado + PostgREST + un servicio de autenticación compatible con JWT, o
adaptar el cliente. La copia semanal (`data.sql`, `auth.sql`, `schema.sql`) es SQL estándar.
Documentar en `docs/DECISIONS.md` si llega el caso.

## Registro de restauraciones probadas
| Fecha | Copia | Entorno | Resultado |
|---|---|---|---|
| 2026-12-05 | Copia de prueba generada con `pg_dump` (PGlite), cifrada con *age* | `npm run backup:check` + prueba automática | ✓ filas idénticas a la base de origen (también cuentas e identidades), textos de varias líneas intactos, sin referencias rotas; una copia sin una tabla, con una cuenta perdida o de una versión más nueva se rechaza |
| — | Primera copia real de producción | Pendiente: tras la puesta en marcha (propietario) | — |
