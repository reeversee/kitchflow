# Base de datos

PostgreSQL estándar (Supabase). Migraciones versionadas en `supabase/migrations/`, aplicadas en
orden. Nunca se edita una migración ya aplicada: los cambios van en una migración nueva.

## Convenciones
- Claves primarias `uuid` (`gen_random_uuid()`), salvo logs (`bigint identity`).
- `restaurant_id` en toda tabla de tenant + FK + índice que empiece por `restaurant_id`.
- Instantes en `timestamptz` (UTC). Fechas de dominio (turnos, caducidades) como `date` local del
  restaurante cuando proceda; la zona horaria está en `restaurants.timezone`.
- Cantidades en `numeric` (nunca `float`).
- Enumeraciones como `text` + `CHECK` (fáciles de ampliar en una migración).
- Archivado (`archived_at`) en lugar de borrado para datos operativos.
- Funciones: `public.*` = API (RPC); `private.*` = auxiliares no expuestas.

## Modelo — fase 2 (aplicado: `20261203000001_foundation.sql`)

```
auth.users (Supabase)
  ├─ profiles (1:1)                display_name, locale, theme
  ├─ platform_admins               operadores que pueden crear restaurantes
  └─ restaurant_memberships (N:M) ─ restaurants
                                     ├─ restaurant_invitations  code_hash, role, max_uses, expires_at
                                     │    └─ invitation_redemptions (invitación × usuario, única)
                                     ├─ password_reset_codes     code_hash, 30 min, 5 intentos
                                     └─ audit_logs               acciones relevantes
private.rate_limit_events          contadores de fallos (limpieza automática > 1 día)
```

Restricciones destacadas: membresía única por (restaurante, usuario); `status='removed'` ⇔
`removed_at` no nulo; `use_count <= max_uses`; módulos activos ⊆ lista conocida.

### RPC disponibles
| Función | Quién | Qué hace |
|---|---|---|
| `my_context()` | autenticado | perfil + membresías activas + si es operador |
| `upsert_my_profile(name, locale, theme)` | autenticado | crea/actualiza su perfil |
| `create_restaurant(name, tz, locale)` | operador | crea restaurante + membresía admin |
| `update_restaurant(...)` | admin | nombre, zona horaria, idioma, módulos |
| `create_invitation(rid, role, max_uses, hours, note)` | admin | devuelve el código **una vez** |
| `revoke_invitation(id)` | admin | anula |
| `accept_invitation(code)` | autenticado | se une a otro restaurante |
| `list_members(rid)` | admin, jefe | equipo (e-mail solo para admin) |
| `change_member_role(id, role)` / `remove_member(id)` | admin | nunca sobre sí mismo |
| `create_password_reset_code(membership_id)` | admin; jefe→cocineros | código de 30 min |
| `svc_preview_invitation`, `svc_redeem_invitation_for_user`, `svc_consume_password_reset` | **solo service_role** (Edge Functions) | alta y reseteo |

## Modelo — fase 3 (aplicado: `20261203000002_inventory.sql`)

```
restaurants
  ├─ units                 sistema (code: kg, g, l, ml, unit, box…) + personalizadas (count)
  ├─ product_categories    18 por defecto, editables/archivables
  ├─ storage_locations     6 por defecto (cámara, congelador, nevera, almacén seco…)
  └─ products              tracking_mode quick|exact, base_unit, min/target, ubicación habitual,
       │                   formato de compra (purchase_unit + factor), quick_status, stock_version
       ├─ inventory_balances   cantidad por (producto, ubicación) — solo modo exacto, ≥ 0
       ├─ inventory_movements  INMUTABLE: tipo, antes/después, motivo, autor, operation_id
       └─ product_favorites    por usuario
view product_stock (security_invoker): estado derivado + cantidad total
```

- **Aislamiento estructural**: FK compuestas `(restaurant_id, id)` en todas las referencias
  (producto → categoría/unidad/ubicación; balances y movimientos → producto/ubicación). Es
  imposible referenciar datos de otro restaurante aunque el cliente lo intente.
  `restaurant_id` no se puede cambiar (trigger + grants por columna).
- **Stock solo por RPC**: `set_quick_status(product, status, operation_id, expected_version?)` y
  `record_stock_movement(product, type, qty, location, operation_id, reason?, to_location?)`.
  Tipos: `count`, `in`, `out`, `waste`, `adjustment` (motivo obligatorio), `transfer`, `receipt`.
  Bloqueo de fila del producto y del balance → sin actualizaciones perdidas; nunca negativo
  (`insufficient_stock`); idempotente por `operation_id` (reintentos y futura cola offline).
- **Estado coherente**: en modo exacto el estado se **deriva** de la cantidad (`out` si 0,
  `low` si ≤ mínimo, `unknown` si nunca contado). En modo rápido es una observación registrada
  con historial (última escritura gana; ver `docs/DECISIONS.md`).
- Valores por defecto sembrados al crear el restaurante, en su idioma (trigger).
- Autor de alta/edición de producto sellado en servidor (`created_by`, `updated_by`).

## Modelo — fase 4 (aplicado: `20261204000003_purchasing.sql`)

```
restaurants
  ├─ suppliers              contacto (teléfono, WhatsApp, correo, web, app), días y horario de reparto
  │    └─ supplier_products proveedor × producto; un solo principal por producto (índice único parcial)
  ├─ purchase_requirements  "necesidades": auto|manual, pending → reviewed → ordered → done | cancelled
  │                         UNA abierta por producto (índice único parcial)
  └─ purchase_orders        placed → partially_received → received | closed | cancelled (operation_id único)
       ├─ purchase_order_items      cantidad pedida/recibida en la unidad del pedido
       └─ purchase_receipts (+items) cada recepción, idempotente por operation_id
```

- **Necesidades automáticas** (`private.refresh_requirement`, disparado por cada movimiento de
  stock y por cambios de mínimo/objetivo/modo/archivado): se crea una si el producto está `low`/`out`
  y no hay otra abierta; se resta lo ya pedido pendiente de recibir; en modo exacto sugiere unidades
  de compra enteras hasta el objetivo; se retira sola si el stock vuelve a `ok` (solo las automáticas
  sin revisar).
- **Pedido**: `place_order` solo con confirmación explícita del jefe (abrir WhatsApp no cuenta).
- **Recepción**: `receive_order` convierte la unidad de compra a la base (`purchase_factor` o
  conversión de dimensión) y escribe el stock mediante las RPC de inventario (movimiento `receipt`;
  productos rápidos pasan a `ok`). Todo en una transacción.

## Modelo — fase 5 (aplicado: `20261204000004_operations.sql`)

```
restaurants
  ├─ restaurant_zones          5 por defecto (cocina caliente, fría, pastelería, lavado, almacén)
  ├─ checklist_templates       tipo (apertura, cierre, …, limpieza), zona, frecuencia (diaria,
  │    │                       días de la semana, día del mes, una vez), hora límite, responsable
  │    └─ checklist_template_items  pasos: marcar | número (°C) | correcto/incorrecto | texto
  ├─ checklist_runs            una por plantilla y día LOCAL (UNIQUE); título/tipo/zona copiados
  │    └─ checklist_run_items  COPIA de los pasos + respuesta, quién y cuándo
  ├─ prep_templates            elaboraciones que se repiten ciertos días
  └─ prep_tasks                elaboraciones del día: objetivo, hecho, estado, bloqueo
```

- **Un motor para checklists y limpieza** (`kind = cleaning`).
- **Historial inmutable frente a cambios de plantilla**: cada ejecución copia los pasos al crearse.
- **Generación perezosa** con `ensure_today()` al abrir la app (sin cron, coste cero), idempotente
  por restricción única; fecha local según `restaurants.timezone`. Un mensual "31" se hace el último
  día de los meses cortos.
- `set_run_item`: valida según el tipo (número obligatorio, "incorrecto" exige explicación); la
  ejecución se completa sola cuando todos los pasos obligatorios están hechos y se reabre si se
  deshace uno. Cocineros: solo el día de hoy; jefes: pueden corregir días anteriores.
- `set_prep_progress`: cualquier miembro registra progreso; bloquear exige motivo; cancelar solo jefes.
- El responsable asignado debe ser miembro activo del restaurante (trigger).

## Modelo — fase 6a (`20261205000005_food_safety.sql`)

```
restaurants
  ├─ haccp_equipment          nombre, tipo, zona, mín/máx (al menos uno), horas de control (≤12)
  │    └─ temperature_records INMUTABLE: valor, límites copiados, en rango, quién y cuándo;
  │         │                 correcciones = registro nuevo (corrects_id, motivo), root_id = medida
  │         └─ corrective_actions  una por medida fuera de rango; pendiente → revisada (jefes)
  └─ incidents                título, categoría, prioridad, estado, zona/equipo, responsable,
       └─ incident_events     resolución; historial: creada, comentario, estado, asignada, prioridad
```

- **Límites por equipo, sin valores universales**: los define el restaurante; cada cambio se audita
  (`haccp.limits_changed`) y cada registro guarda una copia de los límites vigentes.
- **Registros inmutables**: los clientes solo leen; escriben las RPC `record_temperature` y
  `correct_temperature`. Una corrección crea un registro nuevo enlazado (cadena lineal, una por
  registro) con motivo obligatorio; el original se conserva y se audita (`haccp.record_corrected`).
- **Fuera de rango ⇒ acción correctora obligatoria**; la revisan admin/jefe
  (`review_corrective_action`).
- Idempotencia por `operation_id` + huella (`operation_conflict`), como en inventario.
- **Incidencias** solo por RPC con id del cliente (reintento seguro): `create_incident`,
  `comment_incident`, `set_incident_status` (jefes: cualquier transición; responsable: en curso o
  resuelta; resolver/cerrar exige resolución), `triage_incident` (jefes). Cada operación deja un
  recibo interno con huella (`incident_operations`, sin acceso de clientes), incluso si no cambia
  nada: un reintento se aplica una vez y un id reutilizado con otro contenido da `operation_conflict`.
  Dar de baja a un miembro le quita las incidencias abiertas asignadas (queda en el historial).
- Horas de control y exportación CSV mensual se calculan en el dispositivo (hora del restaurante).

## Modelo — fase 6b (`20261205000006_lots_allergens.sql`)

```
restaurants
  ├─ product_lots               producto del inventario O elaboración (nombre); fecha + tipo
  │    │                        (use_by = caducidad, best_before = consumo preferente), lote,
  │    │                        proveedor, recibido/elaborado, abierto, cantidad, ubicación;
  │    │                        estado activo → gastado | retirado (motivo)
  │    └─ lot_events            id = id de operación del cliente + huella: creado, abierto,
  │                             fecha cambiada, gastado, retirado (→ movimiento de merma), reactivado
  └─ products
       └─ product_allergen_profiles  verificado por / cuándo / notas / versión
            └─ product_allergens     (producto, grupo) → contains | may_contain | free
                                     sin fila = PENDIENTE (nunca "no contiene")
```

- **La app no inventa vidas útiles**: las fechas las pone una persona. Cualquiera puede acortar una
  fecha (al abrir o corrigiendo con motivo); alargarla o cambiar el tipo es solo de jefes/admin.
  Todo cambio deja evento y auditoría (`lots.expiry_changed`).
- **Retirar con merma**: si el producto lleva stock exacto, `finish_lot` llama a
  `record_stock_movement` (`waste`) en la misma transacción; si falta stock no se retira nada.
  La cantidad se interpreta en la unidad base: la unidad base queda bloqueada en cuanto un lote
  tiene cantidad (`unit_locked`) y una cantidad en otra unidad se rechaza (`unit_mismatch`).
- Idempotencia: cada operación es un `lot_events` con el id del cliente + huella; reintento = sin
  efecto, mismo id con otro contenido = `operation_conflict`.
- **Alérgenos**: `set_product_allergens` (jefes/admin) sustituye todas las respuestas, guarda quién
  y cuándo, y usa versión optimista (`stale_version`); un reintento del mismo guardado devuelve la
  versión actual. El cliente lee perfil y respuestas en una sola consulta (misma instantánea).
- FEFO, "usar primero" y resúmenes se calculan en el dispositivo con la fecha local del restaurante;
  las listas se leen por páginas (sin perder filas por el límite de 1000 de la API).

## Modelo — fase 7a (`20261206000007_waste.sql`)

```
restaurants
  ├─ waste_reasons      nombre, orden, archivado; code solo en los 8 predeterminados (reservado)
  └─ waste_records      id del cliente; producto (unidad base) O elaboración (nombre + unidad),
                        lote opcional, cantidad, motivo, fecha local, ubicación, observaciones,
                        movement_id (si descontó stock), origen manual | retirada de lote,
                        anulación (quién, motivo, restore_movement_id) — nunca se edita ni borra
```

- `record_waste`: cualquier miembro; valida que todo sea del mismo restaurante, fecha de hoy a
  30 días atrás, «Otros» con observaciones; con `p_take_from_stock` llama a
  `record_stock_movement('waste')` en la misma transacción (sin stock suficiente no se guarda nada).
  Idempotente por id + huella + autor (`operation_conflict`).
- `void_waste`: jefes/admin, o el autor el mismo día local en registros manuales; motivo
  obligatorio; opcionalmente devuelve el stock con un movimiento `in`; auditado (`waste.voided`).
- Trigger en `lot_events`: una retirada con merma (`finish_lot`) crea su registro con el motivo
  predeterminado equivalente (caducado, deterioro, dañado; resto → «Otros»).
- Estadísticas en el dispositivo: solo se suman unidades compatibles (masa → kg, volumen → l,
  el resto por unidad); los registros anulados no cuentan.

## Modelo — fase 7b (`20261207000008_recipes.sql`)

```
restaurants
  ├─ recipes             id del cliente, nombre (único entre activas), categoría libre, es base,
  │                      versión actual (id + número), archivado
  │    └─ recipe_versions  inmutables: descripción, raciones, rendimiento, tiempos, equipamiento,
  │         │              conservación, notas, huella, autor; revisión de alérgenos (quién,
  │         │              cuándo, notas, sugerencia vista = allergen_basis)
  │         ├─ recipe_ingredients  posición; producto | subreceta | texto; cantidad + unidad; nota
  │         ├─ recipe_steps        posición, texto, minutos
  │         └─ recipe_version_allergens  contiene | puede contener | no contiene (pendiente = sin fila)
  └─ recipe_favorites    por persona (solo sus filas)
vista recipe_summaries (security_invoker) · función recipe_allergen_graph (una sola instantánea)
```

- `save_recipe` (jefes/admin): crea la receta o una versión nueva con todo en una transacción;
  versión optimista (`stale_version`), idempotente por id de versión + huella + autor
  (`operation_conflict`); productos, subrecetas y unidades del mismo restaurante y activos;
  bloqueo consultivo por restaurante y comprobación recursiva de ciclos sobre las versiones
  actuales (`recipe_cycle`); auditado (`recipes.saved`).
- `review_recipe_allergens` (jefes/admin): solo sobre la versión actual; lo pendiente no se guarda;
  contador de revisiones optimista (`stale_version`) y recibo por operación (reintento = sin efecto,
  mismo id con otras respuestas = `operation_conflict`): una petición atrasada nunca pisa una
  corrección posterior.
- `recipe_allergen_graph`: versión actual de cada receta con líneas, revisión y sugerencia vista,
  en una sola consulta (las líneas nunca se mezclan con la revisión de otra versión).
- Una subreceta revisada cuenta con su revisión solo en los grupos cuyos ingredientes no han
  cambiado; en los demás gana lo más prudente (revisión o ingredientes).
- `set_recipe_archived`: archivar/recuperar (al recuperar, el nombre no puede chocar).
- Los miembros solo leen; las escrituras van por RPC (salvo favoritas propias).
- La sugerencia de alérgenos y el escalado se calculan en el dispositivo; el escalado redondea a
  3 decimales y nunca muestra 0 para una cantidad positiva.

## Modelo — fase 7c (`20261208000009_schedules.sql`)

```
restaurants
  ├─ schedule_settings   visibilidad para cocineros: team (por defecto) | own
  ├─ shift_templates     turnos tipo: nombre, tramos, descanso, orden, archivado
  ├─ schedule_weeks      (restaurante, lunes): publicada (quién/cuándo), revisión monótona
  │    └─ schedule_entries  una por persona y día: shift | day_off | vacation | absence; tramos,
  │                         descanso, turno tipo, partida, nota, revisión
  └─ schedule_notices    avisos «publicada» / «cambio» por persona (uno sin ver por semana y día)
private.schedule_cleared_cells (día vaciado → revisión) · private.schedule_copy_receipts
```

- `private.shift_minutes`: forma válida de un turno (minutos exactos; salida ≤ entrada = día
  siguiente; el segundo tramo puede empezar tras medianoche; sin solapes; máximo 24 h). Lo usan las
  restricciones de tablas y RPC; la app replica la misma regla.
- RLS: los jefes ven todo; el resto, solo semanas publicadas (ni siquiera la fila de un borrador),
  sus propios días y los del equipo si la visibilidad es `team`; avisos solo los propios.
- `set_schedule_entry` (jefes/admin, persona activa): ficha del día = revisión de la entrada, o
  menos la revisión de semana vista si estaba vacío; contrastada con la marca del último vaciado,
  así un editor atrasado o un reintento tardío nunca resucita ni pisa nada (`stale_version`);
  la misma petición repetida no hace nada; avisa a la persona si la semana está publicada; auditado.
- `copy_schedule_week`: solo sobre semana vacía (`week_not_empty`), personas activas, recibo
  por operación (reintento = mismo resultado; mismo id con otras semanas = `operation_conflict`).
- `publish_schedule_week` (idempotente, avisa), `set_schedule_visibility`, `ack_schedule_notices`.
- Horas trabajadas, totales y descanso < 12 h se calculan en el dispositivo con la zona del
  restaurante (cambios de hora incluidos); es orientativo, no un registro legal de jornada.

## Fase 7d — estadísticas (`20261209000010_reports.sql`)

Sin tablas nuevas: una función de lectura sobre lo existente.

- `report_overview(restaurante, desde, hasta, categoría?, zona?, proveedor?)` → jsonb. **Security
  invoker** (cada tabla aplica su RLS al que llama) + exige jefe/admin (`forbidden`) y un rango
  real de hasta 366 días (`invalid_range`). Fechas locales del restaurante (`timezone`).
- Secciones: stock (situación actual), checklists y limpieza, mise en place, temperaturas (lecturas
  vigentes, no corregidas; fuera de rango; sin acción; días sin registros solo en días terminados
  y equipos con horas de control), mermas (no anuladas, por motivo y lo más registrado),
  caducidades, pedidos (por fecha de pedido; con retraso), incidencias (mediana hasta resolver) y
  actividad registrada (conteos sin filtros).
- Solo cuenta lo registrado: nunca estima ni suma unidades incompatibles. Exportar (CSV con guarda
  de fórmulas, JSON, imprimir) ocurre en el dispositivo.

## Fase 8a — notificaciones (`20261210000011_notifications.sql`)

```
restaurants
  ├─ notifications             por persona: tipo, clave antiduplicados (única), datos para el texto,
  │                            enlace interno (solo rutas de la app), veces, leída
  └─ notification_preferences  tipos apagados por la persona
private.notification_refreshes (último recálculo por persona, sin permisos)
```

- RLS: cada persona solo **lee** sus filas (y si sigue siendo miembro activo); nadie escribe
  directamente. Escriben los disparadores y las RPC (SECURITY DEFINER, `search_path = ''`).
- `private.notification_wanted`: miembro activo + rol (stock, compras, tareas vencidas y
  temperaturas solo jefes/admin) + módulo activo + no apagado por la persona.
- Eventos por disparador: `temperature_records` fuera de rango → jefes (una por equipo y día,
  cuenta repeticiones y vuelve a "sin leer"); `incidents` nueva → jefes, asignada → responsable,
  resuelta → quien la comunicó; `prep_tasks` asignada por otra persona (no las diarias de
  plantilla); `schedule_notices` → la persona (una por semana). Nunca te avisa de tu propia acción.
- `refresh_notifications`: recalcula las situaciones del que llama (máx. una vez por minuto),
  una por tipo y día; borra las leídas de más de 30 días y todas las de más de 90.
- `mark_notifications_read` (las indicadas o todas), `set_notification_preference` (al apagar,
  marca como leídas las pendientes de ese tipo); `ack_schedule_notices` también lee las de horario.

## Fase 9a — copias, exportación e importación (`20261212000013_backups.sql`)
Sin tablas nuevas.
- `export_restaurant(restaurante)`: solo admin (SECURITY DEFINER, `search_path = ''`); máx. 10 por
  hora y persona; queda en `audit_logs` (`restaurant.exported`). Devuelve todo el restaurante en
  **una sola sentencia** (una instantánea coherente): formato `kitchflow.restaurant`, versión 1.
  Excluye invitaciones, códigos de reseteo, límites, recibos, avisos y favoritos; del equipo solo
  nombre visible, rol y estado (sin correo). Las líneas de recepción se filtran por su recepción.
- `import_catalog(restaurante, 'products'|'suppliers', filas, id_operación, vista_previa)`: admin
  y jefe de cocina; máx. 500 filas y 60 llamadas por hora. La vista previa y la importación usan
  la misma validación (unidad existente por código/símbolo/nombre, números con ≤ 3 decimales,
  objetivo ≥ mínimo, proveedor existente, formatos de contacto, días 1–7, repetidos en el archivo).
  Importa todo o nada; los nombres ya existentes se saltan sin modificarlos; crea las categorías y
  ubicaciones que falten; enlaza el proveedor principal; idempotente con
  `private.operation_receipts` (`import_products`/`import_suppliers`); un bloqueo por
  restaurante evita dos importaciones a la vez. Queda en `audit_logs` (`catalog.imported`).
  La vista previa devuelve `preview`, huella de lo que hará cada fila (estado + unidad,
  proveedor, categoría y ubicación resueltos) y de las categorías/ubicaciones nuevas; la importación exige esa huella
  (`preview_required`) y, si al recalcular no coincide, lo deshace todo (`preview_stale`).

## Fase 9b — auditoría y endurecimiento (`20261213000014_hardening.sql`)
Sin tablas nuevas.
- RLS activado en las tablas internas `private.notification_refreshes`,
  `private.operation_receipts`, `private.schedule_cleared_cells` y
  `private.schedule_copy_receipts` (sin políticas: solo las usan funciones SECURITY DEFINER).
- `private.shift_minutes` deja de poder ejecutarla el rol anónimo (`authenticated` y
  `service_role` la conservan: la usan restricciones CHECK de horarios).
- La secuencia de `audit_logs` deja de ser accesible para `anon` y `authenticated` (venía de
  los privilegios por defecto; solo escriben auditoría funciones SECURITY DEFINER).
- Índices: se quita `recipe_ingredients_version_idx` (duplicaba la clave primaria) y se añade
  `purchase_requirements_order_idx` (parcial, `order_id` no nulo) para cerrar necesidades al
  recibir o anular un pedido. El resto de claves ajenas sin índice se aceptan (ver DECISIONS).
- `export_restaurant(restaurante, historial_desde date default null)`: mismo contenido y
  permisos; con fecha, los registros con fecha empiezan ese día en la hora del restaurante
  (`invalid_period` si es futura). Las filas hijas siguen a su padre: pasos de checklist con su
  ejecución; temperaturas por la hora de la medición original (cada medición con todas sus
  correcciones) y acciones correctoras con su medición, aunque se escribieran después. Se quitan columnas internas sin valor fuera de la app (`operation_id`,
  `request_hash`). Devuelve `history_from` y lo anota en la auditoría.
- `supabase/tests/audit.test.ts` comprueba las reglas comunes a todo el esquema y
  `performance.test.ts` los planes de consulta con un año de datos (ver TESTING).

## Modelo global previsto (fase 8)
Se aplicará por fases, cada una con su migración y sus pruebas RLS:
- **Proveedores y pedidos (4)**: `suppliers`, `supplier_products`, `purchase_requirements`
  (una abierta por producto, índice único parcial; descuenta lo ya pedido pendiente de recibir),
  `purchase_orders`, `purchase_order_items`, `purchase_receipts`, `purchase_receipt_items`.
- **Sin conexión (8b, aplicado)**: `checklist_run_items.revision` y `prep_tasks.revision` (trigger,
  sube con cada cambio de respuesta/avance; los clientes no la escriben);
  `private.operation_receipts` (restaurante, id de operación, persona, tipo, huella; 30 días);
  `set_run_item`/`set_prep_progress` con `p_operation_id` y `p_expected_revision`;
  `record_temperature` con `p_measured_at` (≤ 24 h, nunca futura).

## Pruebas
`supabase/tests/*.test.ts` aplican todas las migraciones sobre PGlite con un shim de Supabase y
verifican aislamiento, roles, invitaciones y reseteos. Ver `docs/TESTING.md`.
