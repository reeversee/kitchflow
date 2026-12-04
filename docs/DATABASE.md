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

## Modelo global previsto (fases 6–8)
Se aplicará por fases, cada una con su migración y sus pruebas RLS:
- **Proveedores y pedidos (4)**: `suppliers`, `supplier_products`, `purchase_requirements`
  (una abierta por producto, índice único parcial; descuenta lo ya pedido pendiente de recibir),
  `purchase_orders`, `purchase_order_items`, `purchase_receipts`, `purchase_receipt_items`.
- **Seguridad alimentaria (6)**: `product_lots`, `equipment`, `temperature_records` (correcciones
  como nuevo registro enlazado, nunca UPDATE silencioso), `corrective_actions`, `allergens`
  (14 grupos UE, semilla), `incidents`, `incident_comments`.
- **Avanzado (7)**: `recipes`, `recipe_versions`, `recipe_ingredients` (sin ciclos: comprobación
  recursiva en RPC), `recipe_steps`, `waste_records`, `employee_shifts`.
- **PWA (8)**: `operation_idempotency`, `notifications`, `notification_preferences`.

## Pruebas
`supabase/tests/*.test.ts` aplican todas las migraciones sobre PGlite con un shim de Supabase y
verifican aislamiento, roles, invitaciones y reseteos. Ver `docs/TESTING.md`.
