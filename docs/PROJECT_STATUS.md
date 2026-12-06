# Estado del proyecto

**Última actualización: 2026-12-06**

## Fase actual
Fases 0–9 completadas (https://kitchflow.pages.dev, versión 0.16.0): base, inventario,
proveedores + pedidos, organización operativa, temperaturas APPCC + incidencias, caducidades
(FEFO) + alérgenos, mermas, recetario, horarios, estadísticas, centro de notificaciones, trabajo sin
conexión e instalación, actualizaciones y compatibilidad.
**Fase 9 — preparación de producción** ✅: 9a copias, exportación e importación · 9b auditoría de
seguridad y rendimiento · 9c auditoría de diseño y accesibilidad, pruebas completas,
documentación y despliegue final.
Siguiente: **fase 10 — prueba real** con el equipo, el inventario y los proveedores reales.

**En curso (2026-12-06): rediseño visual «Soft Flow»** en la rama `redesign/soft-flow` (no está
en producción). Nueva identidad (logo K + flujo, rosa #C83B79, eslogan «Tu cocina, en armonía.»),
tokens claro/oscuro, componentes (`ModuleIcon`, `ListRow`, `ProgressBar/Ring`, `SearchInput`),
navegación con tintes por módulo, Inicio por rol con progreso del día y acciones rápidas,
inventario con iconos de categoría (Fluent Emoji, MIT), checklists con casillas grandes y
«Hechas» aparte, tema sin parpadeo, página interna `/dev/design` y documentación
(`BRAND_GUIDELINES`, `UI_UX_GUIDELINES`, `ASSET_LICENSES`, `DESIGN_SYSTEM`).
Para publicarlo: el propietario revisa la vista previa de la rama en móvil real (claro y oscuro)
y da el visto bueno; entonces se fusiona en `main`.

**Pendiente del propietario (fase 9a):**
1. Poner en marcha la copia semanal (`docs/BACKUP.md` → *Puesta en marcha*, ~20 min): clave
   `npm run backup:keygen`, repositorio privado `kitchflow-backups`, secreto y variable.
2. Lanzar la primera copia a mano y comprobarla con `npm run backup:check`; anotarla en el
   registro de `docs/BACKUP.md`.
3. Rotar la clave secreta de Supabase que se pegó en el chat (Supabase → Settings → API Keys).

**App publicada (2026-12-04):** <https://kitchflow.pages.dev> (Cloudflare Pages conectado a GitHub:
cada push a `main` se publica solo). Comprobado: cabeceras de seguridad (CSP, HSTS, X-Frame-Options),
rutas SPA, CORS de las Edge Functions solo para ese origen y localhost, flujo de invitación
web → función → BD respondiendo correctamente.

**Primera prueba real (propietario, 2026-12-03):** login con cuenta creada en el panel, alta como
operador de plataforma, creación del restaurante y siembra automática (12 unidades, 18 categorías,
6 ubicaciones) y alta de un producto: todo correcto en Postgres 17.

## Completado
- Fases 0–2: base del proyecto, sistema de diseño, PWA, i18n es/it, multirrestaurante, alta por
  invitación, reseteo sin correo, equipo, configuración (ver CHANGELOG 0.1.0).
- **Fase 3 — Inventario**: migración `20261203000002_inventory.sql`; lista por categorías con
  búsqueda sin acentos y filtros; cambio de estado con un toque + deshacer; hoja de movimiento
  exacto (recuento, entrada, salida, merma, traslado) con vista previa; revisión rápida por zona
  con progreso; ficha con stock por ubicación e historial; alta/edición/archivado; catálogo de
  categorías, ubicaciones y unidades; favoritos; dashboard con datos reales; módulo desactivable.
- **Fase 4 — Proveedores y pedidos**: migración `20261204000003_purchasing.sql` (ver CHANGELOG 0.3.0).
- **Fase 5 — Organización operativa**: migración `20261204000004_operations.sql`; un único motor
  de checklists y limpieza (plantillas → ejecuciones diarias con pasos copiados), generación
  perezosa e idempotente en la fecha local del restaurante, guardado atómico de plantillas por RPC,
  mise en place de hoy/mañana con recurrentes, zonas, resumen del día en Inicio y Tareas.
- **Fase 6a — Temperaturas e incidencias**: migración `20261205000005_food_safety.sql`; equipos
  con límites propios (auditados) y horas de control; registros inmutables con copia de límites;
  correcciones como registro nuevo con motivo; acción correctora obligatoria fuera de rango y
  revisión por jefes; controles del día en la hora del restaurante; CSV mensual en el dispositivo;
  incidencias con flujo, responsable, comentarios e historial; operaciones idempotentes.
- **Fase 6b — Caducidades y alérgenos**: migración `20261205000006_lots_allergens.sql`; lotes de
  producto o elaboración con caducidad vs. consumo preferente (fechas de la etiqueta, nunca
  inventadas); revisión (caducado / hoy / 2 días), FEFO y "usar primero"; abrir envase, corregir
  fecha (alargar solo jefes), gastado, retirar con motivo y merma atómica en inventario; historial
  por lote; alérgenos de los 14 grupos UE con pendiente ≠ "no contiene", verificación por jefes con
  quién/cuándo y versión optimista; resumen en Tareas.
- **Fase 7a — Mermas**: migración `20261206000007_waste.sql`; registro de producto (unidad base)
  o elaboración, motivo configurable (8 predeterminados), fecha hasta 30 días atrás, lote opcional;
  descuento de stock atómico si es exacto; anulación con motivo (nunca se borra) y devolución de
  stock; retiradas de lote con merma incluidas; estadísticas por periodo, motivo y producto sin
  sumar unidades incompatibles; acceso desde la ficha de producto.
- **Fase 7b — Recetario**: migración `20261207000008_recipes.sql`; fichas con versiones inmutables
  (versión optimista, reintentos idempotentes), ingredientes de inventario / subreceta / texto,
  pasos, tiempos, rendimiento, conservación; subrecetas sin ciclos (bloqueo por restaurante +
  comprobación recursiva); búsqueda, categorías, favoritas, bases; escalado exacto con g↔kg y
  ml↔l; alérgenos heredados como sugerencia y revisión humana por versión (con aviso si cambian
  los ingredientes); modo cocina con pantalla encendida; compartir e imprimir.

- **Fase 7c — Horarios**: migración `20261208000009_schedules.sql` (ver CHANGELOG 0.9.0).
- **Fase 7d — Estadísticas**: migración `20261209000010_reports.sql`; función de lectura
  `report_overview` con permisos del invocador (RLS) + solo jefes/admin; periodos hoy / semana /
  mes / fechas (≤ 1 año) en la hora del restaurante con límites por instantes (usan índices);
  filtros por categoría, zona y proveedor en la URL; stock, tareas, APPCC (días sin registros),
  mermas, caducidades, pedidos, incidencias y actividad; enlaces a cada módulo; exportar CSV
  (guarda de fórmulas compartida en `src/lib/csv.ts`), JSON e imprimir. Solo datos reales.

- **Fase 8a — Notificaciones**: migración `20261210000011_notifications.sql`; eventos por
  disparador (temperatura fuera de rango, incidencias, tareas asignadas, horario) y situaciones
  recalculadas al abrir la app (stock, compras, caducidades, tareas vencidas, mis elaboraciones);
  una por tipo y día, sin duplicados; RLS solo propias y solo si el rol/módulo actual lo permite;
  preferencias por tipo; campana con contador, centro por días y preferencias. Sin Web Push (ver
  DECISIONS).
- **Fase 8b — Sin conexión**: migración `20261211000012_offline_sync.sql`; copia de lectura por
  persona en IndexedDB (Dexie, `kitchflow-u-<id>`, 7 días, se borra al cerrar sesión); cola local
  de cambios rápidos (estado de stock, pasos de checklist/limpieza, elaboraciones, temperaturas con
  la hora de medición, mermas) con id de operación, reintentos con espera creciente, envío en orden
  solo con la sesión de la misma persona; referencia de concurrencia (versión de stock, revisión
  por fila) y recibos por operación en servidor; marcas «Pendiente de enviar» / «Conflicto» /
  «No enviado», barra global y página `/sync`; aviso al cerrar sesión con cambios sin enviar.
- **Fase 8c — Instalación, actualizaciones y compatibilidad** (sin migración): instrucciones de
  instalación según el navegador (Safari/Chrome en iPhone, Chrome/Samsung/Firefox en Android,
  escritorio, aviso dentro de Instagram/WhatsApp); actualizaciones controladas (se descargan solas,
  se aplican cuando la persona quiere y nunca durante un guardado, también desde otra pestaña;
  búsqueda cada hora y al volver a la app; «Más tarde» = 4 h); Perfil → *Acerca de la app* con
  versión, fecha, «Buscar actualizaciones» y protección de los datos del dispositivo; mensaje claro
  en navegadores demasiado antiguos (`public/compat.js`); pantalla no guardada sin conexión con
  mensaje propio; `launch_handler` *focus-existing*; pruebas en WebKit real (`npm run test:compat`)
  y Firefox en CI; `docs/COMPATIBILITY.md`, guía de instalación, solución de problemas y
  publicación/vuelta atrás.
- **Fase 9a — Copias, exportación e importación**: migración `20261212000013_backups.sql`;
  *Más → Copias y datos*: copia completa del restaurante (JSON en una sola instantánea, solo admin,
  limitada y auditada, huella SHA-256 de todo el archivo), hojas de cálculo (ZIP con un CSV por
  módulo, en el dispositivo), comprobar una copia en el dispositivo; importar productos y
  proveedores desde CSV (admin y jefe) con plantilla es/it, vista previa del servidor con errores
  por fila, todo o nada, sin sobrescribir, idempotente y atada a la vista previa. Copia semanal
  cifrada (*age*) de toda la base de datos en un repositorio privado aparte (plantilla
  `ops/backup-repo`): un único `pg_dump`, manifiesto con tablas/filas/migraciones/huellas,
  contraseña fuera de la línea de órdenes. `npm run backup:check` descifra, restaura en PGlite con
  todas las migraciones y compara con el manifiesto. Restauración probada solo en local
  (decisión del propietario).
- **Fase 9b — Auditoría de seguridad y rendimiento**: migración `20261213000014_hardening.sql`
  (RLS también en las tablas internas, sin permisos de cliente sobre la secuencia de auditoría ni
  de anónimos sobre `shift_minutes`, un índice duplicado menos y uno nuevo). Reglas comunes a
  todo el esquema como pruebas (`audit.test.ts`, con listas revisadas de columnas escribibles y
  funciones llamables) y volumen de un año (`performance.test.ts`). Copia del restaurante con
  historial elegible (3 meses / 1 año / todo; antes ~45 MB con un año). CSP fijada al origen
  exacto del proyecto de Supabase al compilar y sin `wss:`. Italiano y ZIP bajo demanda: JS
  inicial 299 → 273 KB gzip, presupuesto vigilado por `npm run budget`; LCP 1,3–1,7 s en 4G con
  CPU lenta. Dependencias sin vulnerabilidades; sin secretos publicados.
- **Fase 9c — Auditoría de diseño y accesibilidad**: revisión de las 67 pantallas en móvil, claro
  y oscuro (capturas en `.impeccable/review/`). Nueva capa `npm run test:a11y` (axe-core, WCAG 2.2
  A/AA) en todas las pantallas, claro y oscuro, móvil y escritorio, más la regla de la casa de
  44 × 44 px en móvil; en CI junto al presupuesto de bundle. Corregido: contraste (texto
  secundario, enlaces fucsia con `accent`, acción del toast), nombres accesibles (campana,
  perfil, sidebar, logotipo, estado de sincronización), calendario mensual de horarios para
  lectores de pantalla, objetivos táctiles (chips, segmentos, interruptores, botones pequeños,
  selectores, enlaces sueltos), opción elegida del selector segmentado visible en oscuro, nombres
  cortados en Equipo. Pantallas nuevas en las capturas: configuración, alta, recuperar
  contraseña, limpieza y ficha de equipo APPCC.

## Últimas pruebas (2026-12-05)
- **Fase 9c**: unitarias + base de datos/seguridad 352 ✓ (44 ficheros) · E2E Chromium 279 ✓
  (3 perfiles) · **accesibilidad 264 ✓** (67 pantallas × claro/oscuro × móvil/escritorio, 0
  infracciones WCAG 2.2 AA, 0 controles < 44 px) · WebKit 41 ✓ (2 omitidas: Service Worker) ·
  LCP 4G con CPU 4× más lenta 1,22–1,63 s (4G lento 2,5–3,0 s, informativo) · presupuesto de
  bundle ✓ (273/280 KB) · build ✓ · lint/format/typecheck ✓.
- **Fase 9b**: unitarias + base de datos/seguridad (PGlite) 352 ✓ (44 ficheros) · E2E Chromium
  279 ✓ (3 perfiles) · presupuesto de bundle ✓ (273/280 KB; italiano 296/305) · LCP en 4G con
  CPU 4× más lenta: bienvenida 1,28 s, en italiano 1,42 s, inicio 1,70 s, inventario 1,51 s (4G
  lento: 2,5–3,1 s, solo informativo) · build ✓ · lint/format/typecheck ✓.
- Auditoría: las reglas se comprobaron inyectando 9 defectos (todos detectados). Volumen: las
  consultas de inicio, inventario, temperaturas, mermas, avisos y estadísticas usan índices con un
  año de datos; copia completa ≈ 45 MB frente a < 15 MB con 90 días.
- Revisión visual en móvil claro/oscuro de *Copias y datos* con el selector de historial:
  correcta; en oscuro la opción elegida del selector segmentado (componente común) se distingue
  poco → para la auditoría de diseño (9c).
- **Fase 9a**: unitarias + base de datos/seguridad (PGlite) 324 ✓ (41 ficheros) · E2E Chromium
  276 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓.
- Copia y restauración: `pg_dump` real (PGlite) → gzip → *age* → descifrar → restaurar sobre
  todas las migraciones → filas idénticas en cada tabla (también cuentas e identidades), textos de
  varias líneas intactos y sin referencias rotas. Se rechazan: copia sin una tabla, con filas de
  menos, con una cuenta perdida, de una versión más nueva, con la clave equivocada o con una
  huella que no coincide. `npm run backup:check` probado de principio a fin con una copia cifrada.
- La tarea semanal (`backup.yml`) no se puede ejecutar aquí (no hay PostgreSQL ni GitHub
  Actions en este equipo): sintaxis de bash comprobada; su primera ejecución real la hace el
  propietario y debe acabar en ✓ y pasar `backup:check`.
- Revisión visual en móvil claro/oscuro de *Copias y datos* (página e importación con vista
  previa y errores): correcta.
- En la ejecución completa, «Buscar actualizaciones» (8c) tardó más de 5 s con el equipo cargado;
  sola pasa 3/3 → espera de esa comprobación ampliada a 15 s en la prueba (la app no cambia).
- Fase 8c: unitarias + BD 285 ✓ · E2E Chromium 261 ✓ · **WebKit (motor de Safari) 40 ✓** (2
  omitidas: Playwright no simula la API tras el Service Worker fuera de Chromium) · build ✓.
- La prueba completa encontró que, en la primera visita, «Buscar actualizaciones» tomaba la
  instalación inicial como versión nueva (esperaba hasta 30 s) → corregido.
- Firefox de Playwright: Windows bloquea su ejecutable en este equipo → se prueba solo en CI.
- Migraciones 0003–0014 aplicadas en Supabase (Postgres 17); la 0014 (fase 9b) el 2026-12-05.
- Revisión visual en móvil claro/oscuro de Perfil → *Acerca de la app* y del mensaje de navegador
  antiguo: el mensaje salía en claro con el móvil en oscuro → ahora sigue el tema del sistema.
- Las pruebas de BD van con 2 procesos a la vez: con más, el equipo agotaba la memoria
  comprometida de Windows (cada PGlite reserva mucha memoria WebAssembly).
- Capturas en móvil claro/oscuro de inventario sin conexión, cambios pendientes y conflicto:
  la marca «Pendiente de enviar» tapaba el nombre → movida bajo el texto.
- Revisión visual en móvil claro/oscuro del centro de notificaciones y sus preferencias: correcta
  (añadido el botón Volver en preferencias).
- Revisión visual en móvil claro/oscuro de estadísticas (semana, fechas + filtros, página
  completa): «Esta semana» ocupaba dos líneas en el selector → periodos cortos (Semana, Mes).
- Revisión visual en móvil claro/oscuro de horarios (semana, mes, equipo, editor, turnos tipo):
  los días del equipo se cortaban en el móvil (sáb/dom fuera de pantalla) y el texto de las
  pastillas quedaba descentrado → tira de 7 días a ancho completo; las etiquetas «Libre» se
  duplicaban con una insignia → solo texto con color y palabra.
- Revisión visual en móvil claro/oscuro del recetario (lista, ficha escalada, modo cocina,
  formulario, revisión de alérgenos): el campo de raciones ocupaba media fila y la columna de
  cantidades dejaba un hueco grande → corregido.
- Revisión visual en móvil claro/oscuro de mermas (lista, formulario, anulación): correcta.
- Revisión visual en móvil claro/oscuro (6b): "Caducidad: Caducidad:" duplicado en la ficha →
  corregido; la opción elegida de alérgenos no se distinguía en oscuro → botones con color e icono
  de estado.

## Revisiones Codex

**Fase 9c — diseño y accesibilidad** (2 hallazgos, ambos en la propia comprobación de 44 px;
corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Media | La excepción de «enlace dentro de una frase» contaba el texto de otros enlaces: una fila de enlaces pequeños pasaba | Solo cuenta el texto del padre que no es de controles (≥ 20 caracteres) |
| 2 | Baja | Se omitían los controles bajo `aria-hidden`, que siguen recibiendo toques | Solo se omite lo `inert` o invisible; sin nuevas infracciones |

**Fase 9b — auditoría y rendimiento** (9 hallazgos: 6 medios, 3 bajos; sin fugas ni escalada;
corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Media | Con historial reducido, una acción correctora escrita hoy sobre una medición antigua salía sin su medición | Temperaturas por la medición original y acciones con su medición + prueba |
| 2 | Media | Quitar `shift_minutes` a PUBLIC también se la quitaba a `service_role` (sus escrituras de turnos fallarían) | Permiso explícito a `service_role` + prueba: funciones de CHECK ejecutables por quien escribe |
| 3 | Media | «Identifica a quien llama» solo buscaba el texto `auth.uid()` | Lista revisada de funciones llamables (cada una con pruebas de comportamiento); la búsqueda queda como aviso |
| 4 | Media | Los permisos por columna (p. ej. leer `code_hash` como anónimo o cambiar `role`) no se detectaban | Comprobación por columna para anónimos y lista revisada de columnas escribibles; además se quitó la secuencia de auditoría a los clientes |
| 5 | Media | La clave ajena compuesta no comprobaba que `restaurant_id` apuntara a `restaurant_id` | Emparejadas por posición |
| 6 | Media | `EXECUTE q INTO …` escapaba a la comprobación de SQL dinámico | Cualquier `EXECUTE` se marca para revisión |
| 7 | Baja | Una función con otra configuración pero sin `search_path` pasaba | Se exige `search_path` explícito |
| 8 | Baja | El presupuesto no contaba los textos en italiano (se esperan antes de pintar) | Total de arranque en italiano (≤ 305 KB) |
| 9 | Baja | El LCP tomaba el primer candidato, no el final | Observador desde el inicio y lectura tras terminar la pantalla |
Las 9 se comprobaron con defectos inyectados; Codex confirmó correctos: la carga perezosa del
italiano (fallo → español, la última elección gana), la CSP fijada y la compatibilidad de
`export_restaurant` con clientes antiguos.

**Fase 9a — copias, exportación e importación** (8 hallazgos: 4 altos, 4 medios; sin escalada ni
fugas entre restaurantes; corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | La restauración quitaba líneas que empiezan por `\` también dentro de textos de varias líneas (dato perdido sin aviso) | Solo se quitan órdenes de psql fuera de literales; finales de línea intactos + prueba |
| 2 | Alta | Datos, cuentas y esquema se volcaban en tres instantáneas distintas | Un único `pg_dump` (formato custom) del que se sacan los archivos con `pg_restore` |
| 3 | Alta | Cambiar de restaurante o de tipo con una vista previa abierta podía importar en otro restaurante | Vista previa ligada a restaurante y tipo; respuestas tardías de otro tipo no se muestran |
| 4 | Alta | Una copia sin una tabla entera (p. ej. auditoría) daba «RESTAURACIÓN CORRECTA» | Manifiesto obligatorio con tablas, filas, migraciones y huellas; se compara tabla a tabla + pruebas |
| 5 | Media | Identidades de acceso sin cuenta no se detectaban | Comprobación de identidades sin cuenta y recuento de cuentas + prueba |
| 6 | Media | Si el catálogo cambiaba entre vista previa y confirmación se importaba más de lo mostrado | Huella de la vista previa; `preview_stale` lo deshace todo + prueba |
| 7 | Media | La huella de la copia solo cubría los datos (se podía cambiar restaurante o fecha) | Huella de todo el archivo salvo la propia huella + prueba |
| 8 | Media | La contraseña de la BD iba en los argumentos de `pg_dump` | Archivo de servicio libpq temporal (600) y borrado al terminar |

Segunda pasada (las 8 correcciones confirmadas; 4 hallazgos medios más, corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 9 | Media | Un texto de varias líneas con una línea «INSERT INTO …» se contaba como otra fila en el manifiesto: una copia buena fallaría | Recuento solo de sentencias fuera de literales (awk); probado con un `pg_dump` real |
| 10 | Media | Sin identidades de acceso, la tabla no se creaba al restaurar y la copia se rechazaba | La tabla se crea siempre + prueba |
| 11 | Media | La huella de la vista previa no incluía qué categoría/ubicación existente se usaría | Se incluye su id (o «nueva») + prueba de categoría sustituida |
| 12 | Media | libpq recorta espacios finales de la contraseña en el archivo de servicio | Contraseña en `PGPASSFILE` con su escape |

**Fase 8c — instalación y actualizaciones** (4 hallazgos: 2 altos, 2 medios; corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Aplicar la actualización en una pestaña recargaba las demás aunque estuvieran guardando | Cada pestaña recarga solo cuando no tiene guardados en curso (`onNeedReload` + espera) |
| 2 | Alta | Recargar sola al fallar la carga de una pantalla podía cortar un guardado o entrar en bucle | Sin recarga automática: pantalla de error con «Recargar» desactivado mientras se guarda |
| 3 | Media | `navigate-existing` al abrir un enlace podía descartar un formulario a medias | `focus-existing` (enfoca la ventana abierta sin navegar) |
| 4 | Media | Un fallo al buscar actualizaciones se mostraba como «Ya tienes la última versión» | Resultado `failed` con su propio mensaje |

**Fase 8b — sin conexión** (9 hallazgos: 5 altos, 4 medios; sin escalada entre restaurantes; corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | La sesión solo se comprobaba al empezar: si cambiaba de cuenta a mitad, la cola seguía enviándose con la nueva | Comprobación antes de cada cambio + prueba |
| 2 | Alta | Una edición hecha mientras se enviaba podía darse por enviada o perderse; recuperar «enviando» al arrancar chocaba con otra pestaña | Reclamo atómico con revisión local (`rev`), confirmación solo si no cambió; recuperación dentro del bloqueo + pruebas |
| 3 | Alta | Si se perdía la respuesta online, el cambio se encolaba como «nunca enviado» y deshacerlo lo borraba | Se encola con el mismo id como «quizá enviado» + prueba |
| 4 | Alta | Pasos y elaboraciones usaban `done_at`/estado como referencia: no veía A → B → A y un reintento podía revertir el cambio de otro | `revision` por fila (trigger) + recibos por operación (`operation_conflict`) + pruebas BD y e2e |
| 5 | Alta | Una copia local leída tarde podía rellenar la caché de la siguiente persona | Comprobación de persona actual antes de rehidratar |
| 6 | Media | El formulario de elaboración tomaba la referencia de datos refrescados mientras estaba abierto | Referencia congelada al abrir; pasos remontados al cambiar la revisión |
| 7 | Media | Lecturas tardías invisibles en la lista de temperaturas | «anotada a las …» en controles y última lectura; columna en el CSV |
| 8 | Media | Cerrar sesión esperaba a la red antes de borrar los datos locales | Primero se borra el dispositivo (máx. 3 s), después la sesión |
| 9 | Media | Se podía descartar un cambio mientras se enviaba | Descarte atómico, bloqueado mientras se envía; aviso de que quizá ya llegó |

Segunda pasada sobre las correcciones (9 hallazgos más: 4 altos, 5 medios; corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 10 | Alta | Editar un cambio quizá enviado y luego volver al estado inicial lo borraba sin enviar nada | La incertidumbre se hereda (`inherited`): volver atrás es un cambio real + prueba |
| 11 | Alta | Los guardados online de pasos y elaboraciones no enviaban la revisión vista | Online y en cola llevan la misma revisión; la RPC devuelve la nueva; `stale_version` → aviso y datos actuales |
| 12 | Alta | La sesión se comprobaba, pero la petición salía con la sesión del cliente en ese momento | Cada envío lleva el token de la persona comprobada (`asUser`) + prueba |
| 13 | Alta | «Deshacer» sin conexión tomaba la versión refrescada y podía pisar el cambio de otro | En cola, deshacer usa la versión que produjo tu cambio |
| 14 | Media | La elaboración enviaba online y en cola contenido distinto con el mismo id | Una sola petición normalizada para ambos caminos |
| 15 | Media | Sustituir un fallo podía borrar un reintento iniciado en otra pestaña | Solo se borran las versiones fallidas vistas antes (id + rev), en una transacción + prueba |
| 16 | Media | Un «aplicar igualmente» con respuesta perdida podía repetirse tras caducar su recibo | Recibos 60 días; la app deja de enviar cambios de más de 21 días (solo descartar) + prueba |
| 17 | Media | El aviso de descarte usaba el estado de cuando se abrió el diálogo | Diálogo con el cambio en vivo; si cambió, se pide confirmar de nuevo + prueba |
| 18 | Media | Un cambio caducado perdía el aviso de «quizá ya llegó» | Se conserva y el mensaje pide comprobar antes de repetirlo + prueba |

**Fase 8a — notificaciones** (4 hallazgos: 3 medios, 1 bajo; sin fugas entre restaurantes; corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Media | Los avisos seguían visibles tras bajar de rol o apagar el módulo | RLS de lectura exige que el tipo siga correspondiendo (rol y módulos actuales) + prueba |
| 2 | Media | El recálculo sumaba los saldos de stock de todos los restaurantes, incluso para cocineros | Solo se calculan los tipos que la persona recibe; `product_stock` suma por producto + pruebas |
| 3 | Media | Con más de 100 avisos leídos recientes, uno antiguo sin leer quedaba inaccesible y la página decía «Todo leído» | Se cargan todos los no leídos y los últimos leídos; el contador viene del servidor + e2e |
| 4 | Baja | Un cambio sin persona conocida (editor SQL) se tomaba como acción de quien comunicó la incidencia | En actualizaciones el actor desconocido queda sin asignar + prueba |

**Fase 7d — estadísticas** (2 hallazgos medios; sin fugas entre restaurantes ni escalada; corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Media | Al cambiar filtros, las cifras anteriores seguían en pantalla y se podían exportar con los filtros nuevos en la cabecera | Aviso «Actualizando…» y exportar/imprimir desactivados mientras llegan las cifras nuevas + e2e |
| 2 | Media | Los límites de fecha convertían cada marca de tiempo: sin uso de índices, un informe de un día recorría todo el historial | Periodo como instantes [inicio, fin) en la zona del restaurante; lotes e incidencias acotados; índices nuevos + prueba de límites con otra zona horaria |

**Fase 7c — horarios** (8 hallazgos: 1 alto, 5 medios, 2 bajos; todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | El editor tomaba la revisión de los datos refrescados mientras estaba abierto: podía pisar el cambio de otro jefe | Fichas de cada día congeladas al abrir; ante `stale_version` se cierra y avisa + e2e |
| 2 | Media | Vaciar un día reiniciaba su ficha a 0: un reintento tardío resucitaba el turno borrado | Ficha de día vacío = −revisión de semana vista, contrastada con la marca del último vaciado + prueba |
| 3 | Media | Copiar semana solo recordaba la última operación: un reintento antiguo volvía a copiar | Recibos por operación (`operation_conflict` si cambian las semanas) + prueba |
| 4 | Media | Un segundo «Copiar semana» en la misma pantalla reutilizaba el id ya usado y no copiaba | El id se renueva tras cada copia confirmada |
| 5 | Media | Horas con segundos: el servidor contaba 24 h donde la app veía un turno inválido | Solo minutos exactos (tablas y RPC) + prueba |
| 6 | Media | El aviso de descanso < 12 h no veía el paso de domingo a lunes | Se cargan los días vecinos para el cálculo + resumen solo de la semana |
| 7 | Baja | Los cocineros veían que existía un borrador (y su actividad) | La fila de semana solo es visible publicada o para jefes + prueba |
| 8 | Baja | Pastillas de días y turnos tipo de 40 px | Mínimo 44 px |

**Fase 7b — recetario** (7 hallazgos: 3 altos, 3 medios, 1 bajo; todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Una subreceta con revisión antigua "sin leche" ocultaba en la receta principal que su nata ahora contiene leche | La revisión solo vale en los grupos cuyos ingredientes no cambiaron; en los demás gana lo más prudente + prueba |
| 2 | Alta | Una revisión de alérgenos atrasada (reintento o dos jefes a la vez) podía pisar una corrección posterior | Contador de revisiones optimista + recibo por operación con huella (`operation_conflict`) + pruebas BD y e2e |
| 3 | Alta | Líneas, revisiones y resumen se leían en peticiones separadas: podían mezclarse versiones | Función `recipe_allergen_graph`: todo de una sola instantánea + prueba |
| 4 | Media | El escalado redondeaba antes de convertir: 0,001 kg × 0,1 salía 0 g | Precisión completa hasta mostrar; se redondea solo al formatear + prueba |
| 5 | Media | Dos reintentos idénticos simultáneos: el segundo daba `stale_version` en vez de repetir el éxito | El recibo se busca después del bloqueo por restaurante |
| 6 | Media | Raciones "10.000" (formato con miles) se releían como 10 | Campo editable sin separador de miles y lectura estricta + prueba |
| 7 | Baja | Un miembro dado de baja seguía viendo sus favoritas (ids) | Políticas de favoritas exigen membresía activa + prueba |

**Fase 7a — mermas** (5 hallazgos: 1 alto, 3 medios, 1 bajo; todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Si se borraba la cuenta del autor (`created_by` NULL), otro cocinero podía anular sus mermas y devolver stock | Comprobación envuelta en `coalesce(..., false)` + prueba |
| 2 | Media | Cantidades válidas como 1,001 se rechazaban por redondeo de coma flotante | Validación sobre el texto (máx. 3 decimales) + pruebas |
| 3 | Media | Tras descontar o devolver stock, la ficha del producto podía mostrar el stock antiguo | Se invalida toda la caché de inventario (también en retiradas de lote) |
| 4 | Media | Productos archivados aparecían como "…" en el historial de mermas | El nombre del producto viene embebido en la consulta + e2e |
| 5 | Baja | La búsqueda de producto no tenía etiqueta accesible | Etiqueta enlazada al campo en `ProductPicker` |

**Fase 6b — caducidades y alérgenos** (4 hallazgos: 2 altos, 2 medios; todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Perfil y respuestas de alérgenos se leían en dos peticiones: podía combinarse una versión nueva con respuestas viejas y pisar otra verificación | Una sola consulta con respuestas embebidas (misma instantánea) + prueba |
| 2 | Alta | Retirar con merma podía descontar 2 g de un lote de 2 kg si cambió la unidad base | Unidad base bloqueada si hay lotes con cantidad; `unit_mismatch` en servidor; la UI solo propone la cantidad en la unidad base + prueba |
| 3 | Media | Listas sin paginar: con >1000 filas se perdían lotes o respuestas de alérgenos | Lectura por páginas con orden estable (`fetchAll`) + prueba |
| 4 | Media | Reintento de un alta con datos editados navegaba al lote sin avisar de que la corrección no se guardó | Se conserva el borrador y se avisa con enlace al lote guardado + e2e |

**Fase 6a — temperaturas e incidencias** (7 hallazgos: 1 alto, 5 medios, 1 bajo; todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Notas como `-1+2` salían como fórmula en el CSV | Solo se respetan números completos; prefijos de fórmula (incl. espacios/control) neutralizados + prueba |
| 2 | Media | Reintentar triaje/resolución con datos editados daba éxito sin aplicar el cambio | Recibo por operación con huella (`incident_operations`) → `operation_conflict`; id nuevo al editar + prueba |
| 3 | Media | Operaciones sin cambios no se recordaban; un reintento tardío deshacía trabajo posterior | El recibo se guarda aunque no cambie nada + prueba |
| 4 | Media | Una hora de control NULL rompía la pantalla de temperaturas | Se descarta al normalizar; el cliente ignora horas mal formadas + pruebas |
| 5 | Media | Si fallaba la carga de desviaciones no se avisaba | Aviso "No se pudieron cargar" en Temperaturas |
| 6 | Media | Exportar sin equipos cargados dejaba nombres en blanco | Exportación bloqueada hasta tener equipos; error visible |
| 7 | Baja | La baja de un miembro le quitaba incidencias sin dejar rastro | Evento "asignada → nadie" en el historial + prueba |

**Fase 5 — organización operativa** (8 hallazgos: 2 altos, 5 medios, 1 bajo; todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Guardar plantilla en varios pasos podía generar ejecuciones con 0 pasos | RPC atómica `save_checklist_template` con ids de cliente (reintento idempotente); `ensure_today` repara ejecuciones vacías + pruebas |
| 2 | Alta | Dar de baja al responsable de una elaboración recurrente bloqueaba toda la generación | `active_assignee` + trigger que limpia asignaciones al eliminar la membresía + prueba |
| 3 | Media | "Mañana" erróneo en cambios de hora | Aritmética de calendario sobre la fecha local + prueba unitaria |
| 4 | Media | La generación quedaba en caché al pasar la medianoche | Fecha local en la clave + `useLocalToday` (comprueba cada minuto) |
| 5 | Media | Respuestas refrescadas dejaban valores antiguos en los campos | La fila se remonta cuando cambia la respuesta guardada |
| 6 | Media | Actualizar pasos podía afectar 0 filas y anunciar éxito | Cubierto por la RPC (comprueba propiedad y rol) |
| 7 | Media | Un error de carga se mostraba como "nada pendiente" | Estado "No se pudo cargar" en Inicio/Tareas; aviso en mise en place |
| 8 | Baja | Plantillas solo con pasos opcionales quedaban abiertas | Se exige al menos un paso obligatorio (`need_required_item`) |

**Fase 4 — pedidos** (9 hallazgos, todos corregidos con pruebas de regresión donde aplica):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Un cocinero podía cancelar necesidades automáticas (NULL en la condición) | `coalesce(..., false)` + prueba |
| 2 | Alta | Se podía recibir más de lo pedido | Error `over_receipt` + CHECK en tabla + prueba |
| 3 | Alta | Cambiar el formato de compra reinterpretaba pedidos ya hechos | Snapshot de conversión en cada línea + prueba |
| 4 | Alta | Recibir un producto archivado no movía stock | Error `product_archived` + prueba |
| 5 | Media | Reutilizar operation_id con otros datos se daba por guardado | Huella de la petición (`request_hash`) → `operation_conflict` + prueba; clave de cliente incluye notas y fecha |
| 6 | Media | Una necesidad anotada por una persona se retiraba sola | Marca `touched` + prueba |
| 7 | Media | Pedidos abiertos antiguos podían desaparecer | Abiertos siempre completos; detalle por id |
| 8 | Media | Alta de producto duplicada si fallaba el proveedor | El reintento actualiza el producto ya creado |
| 9 | Media | Posible interbloqueo entre recepciones simultáneas | Bloqueo de productos en orden fijo antes de mover stock |

**Fase 2** (8 hallazgos: 7 corregidos, 1 aceptado) — ver `docs/SECURITY.md`.

**Fase 3 — inventario** (7 hallazgos, todos corregidos):
| # | Sev. | Hallazgo | Corrección |
|---|---|---|---|
| 1 | Alta | Cambiar la unidad base reinterpretaba el stock (10 kg → 10 g) | Unidad bloqueada si hay historial (trigger `unit_locked`) + UI + prueba |
| 2 | Media | Traslado con >3 decimales creaba stock por redondeo | Cantidades con >3 decimales rechazadas + prueba |
| 3 | Media | Reutilizar `operation_id` con otros datos se anunciaba como guardado | `operation_conflict` en servidor; id por contenido en cliente + prueba |
| 4 | Media | "Deshacer" pisaba un cambio más reciente de otra persona | Deshacer condicionado a la versión; aviso de conflicto |
| 5 | Media | Respuestas desordenadas dejaban caché obsoleta | Solo la última petición por producto escribe; conciliación al terminar |
| 6 | Media | Revisión rápida contaba como revisado un guardado fallido | Se marca solo tras confirmación |
| 7 | Media | Actualización filtrada por RLS (0 filas) se anunciaba como guardada | El cliente exige la fila devuelta (`not_saved`) + prueba |

## Pendiente
- Probar en real el alta de un empleado por invitación y el reseteo con código (Edge Functions).
- Propietario: probar con VoiceOver (iPhone) y TalkBack (Android) las pantallas de la lista de
  `docs/TESTING.md`.
- Propietario: rotar la clave secreta de Supabase que se pegó en el chat (Settings → API Keys).
- Propietario: instalar la app en un iPhone y un Android reales (Perfil → *Instalar la app*) y
  comprobar que al publicar una versión nueva aparece el aviso de actualización.
- Propietario: probar sin conexión en el móvil real (modo avión): marcar stock, pasos y una
  temperatura, volver a conectar y ver que se envían.

## Problemas conocidos
- WebKit en Playwright no es Safari de iOS: la prueba en iPhone real sigue pendiente.
- iOS: sin aviso de instalación nativo ni Background Sync (ver `docs/COMPATIBILITY.md`).
- Concurrencia real multi-sesión no probada (PGlite usa una conexión); razonada con bloqueos de fila.

## Siguiente acción
1. Propietario: probar en el móvil registrar lotes reales, retirar uno con merma, verificar
   alérgenos de algunos productos y anotar mermas reales durante unos días (revisar los motivos).
2. Propietario: dar de alta los equipos APPCC reales con sus límites y horas de control.
3. Propietario: crear 2–3 recetas reales (una base como subreceta), escalarlas y revisar sus
   alérgenos; probar el modo cocina en el móvil durante un servicio.
4. Propietario: probar en modo avión los cambios rápidos y su envío al volver la conexión.
5. Propietario: instalar la app en el móvil y comprobar el aviso de versión nueva.
6. Fase 10 — prueba real: dar de alta al equipo con invitaciones, cargar el inventario y los
   proveedores reales (Copias y datos → Importar) y usarla en servicio; anotar lo que estorba.
