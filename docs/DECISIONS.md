# Registro de decisiones (ADR ligero)

Formato: fecha · decisión · motivo · alternativas descartadas. Las decisiones del propietario
están marcadas **[Propietario]**.

### 2026-12-03 · Alta sin correo electrónico **[Propietario]**
- Cuentas creadas solo por la Edge Function `join` tras validar un código de invitación (que actúa
  como verificación de identidad). Registro público desactivado en Supabase Auth.
- Recuperación de contraseña: el admin (o el jefe, para cocineros) genera un código de un solo uso
  (30 min, 5 intentos) que el empleado canjea en "¿Has olvidado la contraseña?".
- Motivo: el SMTP gratuito de Supabase solo envía a miembros del equipo de Supabase (2/h). Evita
  depender de un proveedor de correo externo.
- Descartado (por ahora): SMTP de Gmail, Brevo. Se puede añadir correo más adelante sin rediseño.

### 2026-12-03 · Pruebas de base de datos con PGlite, sin Docker **[Propietario]**
- Las migraciones y políticas RLS se prueban en PGlite (Postgres compilado a WASM, solo npm) con
  un "shim" que emula roles y `auth.uid()` de Supabase (`supabase/tests/helpers/supabase-shim.sql`).
- Riesgo: diferencias entre PGlite (PG 19) y Supabase (PG 15/17). Mitigación: no usar funciones
  posteriores a PG 15; validar cada migración en el proyecto de pruebas de Supabase antes de
  producción (`docs/DEPLOYMENT.md`).

### 2026-12-03 · Español e italiano desde el inicio **[Propietario]**
- i18next con recursos tipados; `it.ts` debe cumplir el tipo de `es.ts` (paridad comprobada por
  TypeScript y por un test). Preferencia por usuario (`profiles.locale`), restaurante con idioma por
  defecto.

### 2026-12-03 · oxlint en lugar de ESLint
- La plantilla oficial de Vite 8 usa TypeScript 7 + oxlint. `typescript-eslint` 8.x solo admite
  TypeScript < 6.1, así que ESLint no podría analizar tipos. oxlint incluye reglas de hooks,
  jsx-a11y, import (ciclos) y vitest, y es mucho más rápido. Prettier se mantiene para el formato.

### 2026-12-03 · Funciones auxiliares de autorización en el esquema `private`
- `private.is_member`, `has_role`, etc. son SECURITY DEFINER para evitar recursión de RLS, y viven
  fuera de `public` para que PostgREST no las exponga como endpoints.

### 2026-12-03 · Escrituras sensibles solo vía RPC
- Membresías, invitaciones, roles y configuración del restaurante no tienen permisos de
  INSERT/UPDATE directos para `authenticated`; se modifican con RPCs que validan rol y pertenencia.
  Las funciones que registran intentos fallidos devuelven `{ok:false}` en lugar de lanzar excepción
  (una excepción desharía el registro y anularía el rate limiting).

### 2026-12-03 · Códigos con hash y alfabeto sin ambigüedades
- Invitaciones de 10 caracteres (≈50 bits) y reseteos de 8 (≈40 bits + caducidad + 5 intentos),
  alfabeto de 32 símbolos sin I/O/0/1. Solo se guarda SHA-256 del código normalizado; el código se
  muestra una vez. El enlace de invitación lleva el código en el fragmento `#` (no llega a logs).

### 2026-12-03 · Creación de restaurantes cerrada
- Solo usuarios en `platform_admins` (gestionado desde el editor SQL) pueden crear restaurantes,
  con límite de 5/día. Sin registro público ni suscripciones.

### 2026-12-03 · Native `<dialog>` para modales y hojas
- Foco atrapado, Esc, capa superior y fondo inerte nativos (Safari ≥ 15.4). Evita dependencias.
  Hoja inferior en móvil, diálogo centrado en escritorio.

### 2026-12-03 · Chunks de vendor y precache solo latino
- División en `vendor-react`, `vendor-router`, `vendor-supabase`, `vendor-forms` para que los
  despliegues no invaliden librerías. JS inicial ≈ 210 KB gzip. Las variantes cirílica/griega de
  Inter se excluyen del precache (se cargan solo si se necesitaran).

### 2026-12-03 · E2E con API simulada
- Playwright prueba la interfaz contra un mock de los endpoints de Supabase (`e2e/support`), para
  que el CI no necesite un proyecto en la nube. La autorización real se prueba en SQL (PGlite).
  Pruebas E2E contra Supabase real: manuales en el proyecto de pruebas hasta tener uno dedicado.

### 2026-12-03 · Uso casi exclusivo en teléfono **[Propietario]**
- Cada pantalla se diseña y verifica primero a ~390 px: acciones al alcance del pulgar, hojas
  inferiores, objetivos ≥ 44 px, búsqueda y filtros fijos. El escritorio es secundario.

### 2026-12-03 · Inventario: FK compuestas, estado derivado, stock solo por RPC
- Ver `docs/DATABASE.md` (fase 3). Motivo: integridad entre restaurantes garantizada por el
  esquema (no por el cliente) y estado/cantidad imposibles de desincronizar.

### 2026-12-03 · Estado rápido = observación con "última escritura gana"
- En modo rápido, dos cocineros marcando a la vez describen lo que ven; gana la última y ambas
  quedan en el historial. Bloquear con conflictos haría la revisión rápida inutilizable en
  servicio. La RPC acepta `expected_version` opcional para flujos que necesiten detectarlo
  (sincronización offline, fase 8). En modo exacto los movimientos son deltas sobre el valor actual
  (nunca se pierden) y los recuentos son absolutos por naturaleza.

### 2026-12-03 · Búsqueda en cliente sobre la lista completa
- Una cocina tiene cientos de productos: se cargan todos los activos (tope 2.000) en una petición
  y la búsqueda (sin acentos ni mayúsculas) y los filtros son instantáneos y funcionarán desde
  caché offline. Revisar si algún restaurante supera ~1.500 productos.

### 2026-12-03 · Un toque cicla el estado (con deshacer)
- En la lista, tocar la píldora pasa Suficiente → Queda poco → Agotado → Suficiente, con aviso y
  botón "Deshacer". En la revisión rápida hay tres botones grandes (un toque exacto). Cada cambio
  viaja con un `operation_id` único.

### 2026-12-03 · "Revisión rápida" en la cabecera, no flotante
- Un botón flotante tapaba la columna de estados (la zona que más se toca). Se movió a la cabecera.

### 2026-12-03 · Tokens de color ajustados a WCAG AA
- `#E91E63` se mantiene como color de identidad (logo, marcas, formas grandes). Los botones usan
  `#D81B60` (4,95:1 con texto blanco); el texto fucsia en claro usa `#C2185B` y en oscuro `#F472B6`.
  Éxito/aviso oscurecidos para pasar 4,5:1 sobre sus fondos suaves.

### 2026-12-05 · Notificaciones internas, sin cron ni Web Push (por ahora)
- Los **eventos** (lectura fuera de rango, incidencia nueva/asignada/resuelta, tarea asignada,
  cambio de horario) se guardan con disparadores en la misma transacción. Las **situaciones**
  (agotados, stock bajo, por pedir, pedidos con retraso, caducidades, tareas vencidas, mis
  elaboraciones de hoy) se recalculan para cada persona al abrir la app y cada 5 min con la app
  visible (como máximo una vez por minuto en el servidor): una por tipo y día, se actualiza mientras
  no se lee y desaparece si la situación se resuelve.
- Motivo: coste 0 y sin piezas extra (sin `pg_cron` ni funciones programadas); la persona ve los
  avisos justo cuando abre la app, que es cuando puede actuar.
- Web Push queda fuera de momento: exige claves VAPID en una Edge Function, envío desde el servidor
  y en iPhone solo funciona con la PWA instalada (iOS 16.4+); la especificación pide no prometer
  entregas que no se pueden garantizar. Se reevaluará cuando el uso real lo pida.

### 2026-12-05 · Sin conexión: cola local con referencia de concurrencia (no «gana el último»)
- Solo se encolan las acciones rápidas del servicio (estado de stock, pasos de checklist,
  elaboraciones, temperaturas, mermas). Recuentos exactos, correcciones y fichas exigen conexión:
  aplicarlos tarde sobre un valor que ha cambiado daría datos falsos.
- Cada cambio guarda lo que vio la persona (versión de stock; `revision` del paso de checklist o
  de la elaboración). El servidor lo compara y, si otro lo cambió, responde conflicto; la persona
  decide (aplicar sin referencia o descartar). Repetir un cambio ya aplicado es inocuo (recibo por
  id de operación).
- Se descartó comparar `done_at` o estado/cantidad: no detecta A → B → A (otro desmarca lo que
  marcaste y tu reintento lo volvería a marcar). Una revisión por fila que solo sube sí.
- Recibos 60 días y envío solo de cambios de ≤ 21 días: el margen garantiza que un reintento
  nunca llega cuando el servidor ya olvidó la operación.
- Límite aceptado: si editas un cambio que quizá ya llegó al servidor, el nuevo conserva la
  referencia antigua y puede salir como conflicto falso. Es seguro (decides tú).
- La caché local guarda siempre lo que dijo el servidor; lo pendiente se dibuja encima con su
  marca. Así una recarga nunca convierte un cambio local en «dato del servidor».
- Las lecturas de temperatura conservan la hora del dispositivo (≤ 24 h, nunca futura) porque en
  APPCC importa cuándo se midió; `created_at` del servidor delata cualquier retraso.
- Sin Background Sync del Service Worker: no existe en iPhone. El envío ocurre con la app abierta
  (al volver la conexión o a primer plano).

### 2026-12-05 · Instalación, actualizaciones y compatibilidad (fase 8c)
- Actualizaciones siempre a elección de la persona (aviso + Perfil), nunca automáticas en mitad
  del servicio, y bloqueadas mientras se guarda algo. Los cambios sin enviar viven en IndexedDB y
  sobreviven a la recarga.
- Mínimos: iOS 16.4, Chrome/Edge 111, Firefox 128, Samsung 22 (los fija Tailwind 4 y el JS que
  usamos). Por debajo, aviso claro en vez de app rota; no se añaden polyfills (más peso para todos
  por una minoría que puede actualizar gratis).
- Instrucciones por navegador detectado por *user agent* solo para la ayuda de instalación, nunca
  para activar o desactivar funciones (eso se comprueba con la capacidad real).
- Sin imágenes de arranque específicas de iOS (~20 tamaños que mantener): la propia app pinta su
  pantalla de carga al instante.
- WebKit real en las pruebas (y Firefox en CI). Firefox no puede ejecutarse en el PC del
  propietario (Windows lo bloquea); no se toca esa protección.

### 2026-12-05 · Copias de seguridad, exportación e importación (fase 9a)
- **Copia completa semanal en GitHub Actions** (decisión del propietario): repositorio privado
  aparte porque el de la app es público; cifrada con *age* (estándar abierto, sin cuentas ni
  servicios) para una clave que solo tiene el propietario. Descartados: servicios de copia de
  pago, guardar copias en Supabase Storage (mismo proveedor que puede fallar) y copias manuales
  (se olvidan).
- **Restauración probada solo en local** (decisión del propietario: sin segundo proyecto de
  Supabase). Se compensa con una comprobación estricta: una sola instantánea, manifiesto con
  tablas/filas/migraciones, restauración completa sobre las migraciones actuales y comparación
  tabla a tabla. El procedimiento de emergencia contra Supabase real queda documentado y sin
  ejecutar.
- **Exportación por restaurante en JSON con huella** (no SQL): legible fuera de KitchFlow y sin
  datos de otros restaurantes; no se puede «subir» de vuelta (restaurar mezclando con datos vivos
  es más peligroso que útil). Hojas de cálculo generadas en el dispositivo (sin coste de
  servidor).
- **Importación solo de productos y proveedores**, solo altas (nunca modifica), todo o nada y
  atada a la vista previa: es lo que se carga a mano al empezar. Recetas, stock o históricos no
  se importan (riesgo alto de datos erróneos, poco uso).

### 2026-12-05 · Auditoría de seguridad y rendimiento (fase 9b)
- **Reglas de seguridad como pruebas** (`audit.test.ts`) en vez de una revisión puntual: cada
  migración futura se comprueba contra ellas; las excepciones están en la prueba con su motivo.
- **Claves ajenas sin índice aceptadas** (≈ 100, sobre todo «quién lo hizo» y referencias a
  catálogo): solo cuestan al borrar la fila referenciada, y en KitchFlow casi todo se archiva. Se
  indexa solo la que se usa en un flujo frecuente (`purchase_requirements.order_id`). Revisar si
  algún borrado se vuelve lento.
- **Historial en la copia del restaurante** (1 año por defecto): con un año de uso intenso la
  copia completa pasa de 40 MB, demasiado para descargar y abrir en un móvil. El catálogo va
  siempre completo; la copia semanal de la base de datos sigue guardando todo.
- **CSP con el origen exacto de Supabase**, fijado al compilar (antes `*.supabase.co`): otro
  proyecto de Supabase no puede recibir datos aunque se inyectara código. Sin `wss:` (no se usa
  Realtime).
- **Italiano bajo demanda**: ~23 KB menos para todos; quien usa italiano lo descarga una vez.
- **Presupuesto inicial 260 → 280 KB**: Dexie (modo sin conexión, fase 8b) tiene que cargarse
  antes de pintar para mostrar los datos guardados; cargarlo después solo añadiría una espera. El
  LCP medido (1,3–1,7 s en 4G con CPU lenta) cumple el objetivo, y el límite queda vigilado por
  `npm run budget`.

## 2026-12-05 · Fase 9c (diseño y accesibilidad)
- **Accesibilidad comprobada por máquina en cada pantalla** (`npm run test:a11y`, axe-core,
  licencia MPL-2.0, solo en desarrollo): reglas WCAG 2.2 A/AA en claro y oscuro, móvil y escritorio,
  dentro del CI. Una pantalla nueva entra en `e2e/support/screens.ts` y queda cubierta. La
  herramienta no sustituye a un lector de pantalla real: sigue en la lista manual.
- **44 × 44 px en el móvil para todo control**, comprobado junto a axe. WCAG 2.2 pide 24 px; en una
  cocina (manos mojadas, guantes, prisa) se mantiene la regla más estricta. En escritorio los
  botones pequeños vuelven a 36 px.
- **`primary` no es color de texto**: en oscuro da 3,6:1. El texto fucsia usa `accent`; `subtle`
  queda para iconos decorativos.
- **Sin `DESIGN.md` aparte**: el sistema de diseño vive en `docs/DESIGN_SYSTEM.md` (y los tokens en
  `src/styles/index.css`); un segundo documento acabaría contradiciéndolo.

## 2026-12-06 · Rediseño Soft Flow (rama `redesign/soft-flow`)
- **Nueva dirección visual Soft Flow** pedida por el propietario: rosa #C83B79, neutros grises
  suaves, tarjetas sin borde, tinte por módulo (`ModuleIcon`), Inter, Lucide. Arquitectura,
  datos, permisos y lógica no cambian. Se trabaja en una rama y **no se publica en producción**
  sin validación y visto bueno del propietario.
- **Colores del brief ajustados a AA** donde no llegaban: texto rosa #B22F69, terciario #6B6B74,
  éxito #2F7049; en oscuro el primario es rosa claro con texto oscuro (6,99:1) y los rellenos de
  estado llevan `on-state` oscuro.
- **Tintes = identidad, nunca estado.** El estado siempre lleva texto (y `danger`/`warning`).
- **Categorías con Fluent Emoji plano (MIT, Microsoft)**, copiados al repositorio (sin CDN),
  asignados por palabras clave; sin coincidencia → icono neutro. Licencias en
  `docs/ASSET_LICENSES.md`.
- **Tema antes del primer pintado** con `public/theme-boot.js` (archivo propio: la CSP prohíbe
  scripts en línea).
- **Fecha/hora con controles nativos** en lugar de Calendar/DatePicker propios: mejor en móvil,
  accesibles y sin dependencias. `Tabs`/`Dropdown` no se crean hasta que un flujo los necesite.
- **Página interna `/dev/design`** con tokens y componentes, solo en `npm run dev` (la ruta se
  elimina del build de producción); textos en inglés por ser herramienta de desarrollo.
- Se mantiene **sin `DESIGN.md` aparte**: `docs/DESIGN_SYSTEM.md` + `BRAND_GUIDELINES.md` +
  `UI_UX_GUIDELINES.md`.
