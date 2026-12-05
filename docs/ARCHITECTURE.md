# Arquitectura

## Visión general

```
 Navegador / PWA instalada                       Supabase (plan Free)
 ┌──────────────────────────────┐   HTTPS       ┌────────────────────────────────┐
 │ React SPA (Vite)             │──────────────▶│ PostgREST  /rest/v1            │
 │  · TanStack Query (caché)    │  anon key +   │   └─ PostgreSQL + RLS + RPC    │
 │  · i18next (es/it)           │  JWT usuario  │ Auth       /auth/v1            │
 │  · Service Worker (Workbox)  │               │ Edge Fns   /functions/v1       │
 │  · IndexedDB/Dexie (fase 8)  │               │   join · reset-password        │
 └──────────────────────────────┘               │   (usan service_role, servidor)│
        ▲ archivos estáticos                    └────────────────────────────────┘
 Cloudflare Pages (*.pages.dev, HTTPS, _headers)
```

- **Sin servidor propio.** Toda la lógica sensible vive en PostgreSQL (RLS + funciones RPC
  SECURITY DEFINER) o en Edge Functions mínimas que necesitan la clave de servicio (crear usuarios,
  cambiar contraseñas).
- **La clave `anon` es pública por diseño**; la seguridad la dan RLS y las RPC. La `service_role`
  solo existe como secreto en Edge Functions.

## Frontend

| Carpeta | Contenido |
|---|---|
| `src/app` | `App.tsx` (providers), `router.tsx` (rutas con carga diferida), `RouteGates.tsx` (público/protegido), `modules.tsx` (registro de módulos y navegación), `queryClient.ts` |
| `src/components/ui` | Sistema de diseño: Button, IconButton, Field, Input, Select, Textarea, PasswordInput, SegmentedControl, Switch, Badge, Card/Section, Alert, Sheet (dialog), ConfirmDialog, Toast, EmptyState, Skeleton, PageHeader, Logo |
| `src/components/layout` | AppShell, Sidebar (escritorio, contraíble), TopBar + BottomNav (móvil), AuthLayout, RestaurantSwitcher, Avatar |
| `src/components/system` | Estados: 404, acceso denegado, error de ruta, módulo en desarrollo, sin conexión, actualización disponible, instalación PWA, configuración pendiente |
| `src/features/<x>` | Una carpeta por funcionalidad: `api.ts` (acceso a datos), páginas y componentes propios |
| `src/lib` | `supabase.ts`, `i18n.ts`, `permissions.ts`, `theme.ts`, `format.ts`, `errors.ts`, `env.ts` |
| `src/locales` | `es.ts` (fuente) e `it.ts` (paridad tipada) |

### Flujo de sesión
1. `AuthProvider` lee la sesión de Supabase (localStorage `kitchflow.auth`) y escucha cambios.
2. `RestaurantProvider` llama a la RPC `my_context` (perfil + membresías) y resuelve el restaurante
   activo (preferencia guardada por usuario). Aplica idioma y tema del perfil.
3. `ProtectedApp` decide: sin sesión → bienvenida; sin membresías → canjear invitación (o crear
   restaurante si es operador de plataforma); con membresía → `AppShell`.
4. Al cerrar sesión se vacía la caché de TanStack Query y las preferencias por usuario
   (dispositivos compartidos). En fase 8 también la base IndexedDB del usuario.

### Datos y caché
- TanStack Query con claves por restaurante (`['members', restaurantId]`), `staleTime` 30 s,
  sin reintentos en errores de permiso, sin polling. Invalidación explícita tras cada mutación.
- Sin Realtime todavía; se añadirá solo donde aporte valor (p. ej. lista de necesidades en vivo).

### PWA
- `vite-plugin-pwa` (Workbox `generateSW`), `registerType: 'prompt'`: la nueva versión espera a
  que el usuario pulse "Actualizar" (no se pierden formularios a medias). `UpdateProvider`
  (`src/components/system/AppUpdates.tsx`) comprueba cada hora y al volver a primer plano (máx.
  cada 15 min); «Más tarde» pospone 4 h; no se aplica mientras hay una mutación en curso, y cada
  pestaña abierta solo recarga cuando terminan sus propios guardados (`onNeedReload`). Perfil →
  *Acerca de* muestra versión (`package.json`, fijada en el build) y permite buscar y aplicar.
- Tras un despliegue, una pantalla de la versión anterior puede no encontrar su código. No se
  recarga sola (podría cortar un guardado o entrar en bucle con mala conexión): la página de error
  lo explica («no se pudo abrir» / «no guardada sin conexión») y *Reintentar* espera a que no haya
  guardados en curso.
- `public/compat.js` (antes que la app) muestra un aviso si el navegador es demasiado antiguo y
  evita arrancar una app rota (ver `docs/COMPATIBILITY.md`).
- Instalación: instrucciones por navegador (`src/lib/platform.ts`), aviso nativo donde existe
  (`beforeinstallprompt`), detección de modo instalado y `appinstalled`. Manifest con
  `launch_handler` (reabrir enfoca la ventana existente). Almacenamiento persistente pedido
  automáticamente si está instalada (salvo Firefox, que pregunta) o desde Perfil.
- Precache del "app shell" (JS/CSS/HTML/iconos/fuente latina). Las respuestas de la API **no** se
  cachean en el Service Worker: los datos sin conexión van en IndexedDB por usuario (ver abajo)
  para poder borrarse al cerrar sesión.

### Sin conexión (`src/features/offline`)
- **Base local por usuario** (Dexie, `kitchflow-u-<userId>`): tabla `cache` (copia
  deshidratada de TanStack Query, solo raíces útiles en cocina: inventario, tareas, recetas,
  APPCC, mermas, caducidades, alérgenos, horarios, contexto) y tabla `outbox` (cambios sin enviar).
- **Arranque**: `OfflineProvider` (entre Auth y Restaurant) abre la base y rehidrata la caché
  antes de pintar la app (con tiempo máximo), así que sin conexión se ve lo último cargado. La
  copia se guarda 2 s después de cada carga y al pasar a segundo plano; caduca a los 7 días y se
  descarta si cambia la versión de la app (`KITCHFLOW_BUILD_ID`). `gcTime` 24 h.
- **Escrituras** (`useOffline().write`): primero online con el mismo id de operación; si no hay
  conexión, si ya hay un cambio esperando para lo mismo o si la conexión falla a mitad, va a la
  cola. Si la conexión falla a mitad, el cambio se encola con el mismo id y como «quizá enviado»
  (el servidor lo reconoce si llegó). Un cambio nuevo sobre lo mismo sustituye al que espera
  **conservando la referencia original** (versión/revisión que vio la persona); volver al estado
  inicial antes de enviar lo elimina, pero solo si nunca se intentó enviar.
  Las mutaciones usan `networkMode: 'always'` (las que no admiten cola fallan al momento).
- **Envío**: en orden, uno a la vez por usuario (`navigator.locks` entre pestañas), al volver la
  conexión, al volver a primer plano, tras refrescar la sesión y cada 15 s si hay algo esperando.
  Antes de cada cambio se comprueba que la sesión sigue siendo de la misma persona y la petición
  sale con su token (`asUser`). Cambios de más de 21 días no se envían (solo descartar). Cada envío se
  «reclama» en una transacción (pasa a «enviando», cuenta el intento) y su resultado solo se
  aplica si la fila sigue en la misma revisión local (`rev`): una edición o un descarte hechos
  mientras viajaba nunca se pierden ni se confirman por error. Lo que quedó «enviando» (pestaña
  cerrada) vuelve a la cola al empezar la siguiente pasada, dentro del bloqueo.
  Error de red/JWT → reintento con espera creciente (2 s … 5 min); `stale_version`/conflicto →
  «Conflicto» (la persona decide: aplicar sin referencia o descartar); otro error → «No enviado»
  con motivo traducido. Al llegar se invalidan las consultas afectadas.
- **Pantalla**: la caché guarda siempre los valores del servidor; lo pendiente se superpone al
  mostrar (inventario, pasos de checklist, elaboraciones) con la marca «Pendiente de enviar»;
  barra global bajo la cabecera y página `/sync` para revisar, reintentar, aplicar o descartar.
- Solo con conexión: recuentos exactos de stock, correcciones de temperatura, crear/editar
  fichas y todo lo administrativo.
- Manifest con iconos normales y maskable, `apple-touch-icon`, `viewport-fit=cover` y safe areas.

### Copias y datos (`src/features/data`, `scripts/backup`)
- `/data` (admin; importar también jefe de cocina). La copia del restaurante es una sola llamada
  (`export_restaurant`, una instantánea); el dispositivo le añade versión de la app y huella
  SHA-256 (`exportFile.ts`) y, si se piden hojas de cálculo, genera un CSV por módulo y los
  comprime en ZIP (`sheets.ts`, fflate). Comprobar una copia no envía nada al servidor.
- Importación: el CSV se lee en el dispositivo (`src/lib/csvParse.ts`, cabeceras es/it/en en
  `importRows.ts`), el servidor valida y devuelve la vista previa con su huella, y la
  confirmación reenvía las mismas filas con esa huella y un id de operación. La vista previa queda
  ligada al restaurante y al tipo con los que se pidió.
- Copia completa: tarea en el repositorio privado `kitchflow-backups` (plantilla en
  `ops/backup-repo`); `npm run backup:check` (`scripts/backup`) descifra, restaura en PGlite
  con la misma base de migraciones que las pruebas y compara con el manifiesto.

### Rendimiento
- Todas las pantallas con `React.lazy`. Chunks de vendor estables. Lo que solo usa una pantalla
  se queda en su chunk (fflate, el ZIP de *Copias y datos*). JS inicial ≈ 273 KB gzip (incluye
  Dexie, la base local del modo sin conexión, que debe estar antes de pintar).
- **Idiomas**: el español (idioma fuente y de reserva) va en el bundle; el italiano (~23 KB) se
  descarga solo para quien lo usa. La app espera a tener el idioma de la persona antes de pintar
  (sin destello en español); si no puede cargarlo (sin conexión y nunca descargado), arranca en
  español. El Service Worker lo guarda como el resto, así que funciona sin conexión.
- Presupuesto (`npm run budget`, parte de `npm run check`): JS inicial ≤ 280 KB gzip (era 260
  hasta que el modo sin conexión añadió Dexie), ≤ 305 KB en italiano (sus textos se esperan antes
  de pintar); cada pantalla ≤ 15 KB gzip encima. LCP < 2,5 s en 4G de gama media con la CPU 4× más
  lenta, primera visita sin caché, último candidato tras terminar la pantalla: 1,3–1,7 s (italiano
  1,4 s) (`PERF=1 npx playwright test perf`). En 4G lento (1,6 Mbps) 2,5–3,2 s; a partir de la segunda visita todo
  sale del dispositivo.
- Base de datos: consultas de las pantallas con un año de datos de un restaurante grande sin
  recorridos completos de las tablas que crecen (`performance.test.ts`). Sondeo: avisos cada
  60 s, el resto 5–10 min, nada en segundo plano; sin Realtime.

## Backend
Ver `docs/DATABASE.md` y `docs/SECURITY.md`.

## Pruebas
Ver `docs/TESTING.md`.
