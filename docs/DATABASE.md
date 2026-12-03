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

## Modelo global previsto (fases 3–8)
Se aplicará por fases, cada una con su migración y sus pruebas RLS:

- **Inventario (3)**: `units`, `product_categories`, `storage_locations`, `products`
  (modo `quick|exact`, stock mínimo/objetivo, unidad base, conversión de compra),
  `inventory_balances` (producto × ubicación, `version` para concurrencia optimista),
  `inventory_movements` (inmutable: anterior, nuevo, tipo, motivo, usuario, `operation_id`
  único para idempotencia), `product_allergens`.
- **Proveedores y pedidos (4)**: `suppliers`, `supplier_products`, `purchase_requirements`
  (una abierta por producto, índice único parcial; descuenta lo ya pedido pendiente de recibir),
  `purchase_orders`, `purchase_order_items`, `purchase_receipts`, `purchase_receipt_items`.
- **Organización (5)**: motor común `task_templates`/`task_instances` (recurrencia con clave única
  por plantilla+fecha local para no duplicar), `checklist_templates/_items`, `checklist_runs/_items`
  (copia del texto de la plantilla: editar la plantilla no altera el histórico), `preparation_*`.
- **Seguridad alimentaria (6)**: `product_lots`, `equipment`, `temperature_records` (correcciones
  como nuevo registro enlazado, nunca UPDATE silencioso), `corrective_actions`, `allergens`
  (14 grupos UE, semilla), `incidents`, `incident_comments`.
- **Avanzado (7)**: `recipes`, `recipe_versions`, `recipe_ingredients` (sin ciclos: comprobación
  recursiva en RPC), `recipe_steps`, `waste_records`, `employee_shifts`.
- **PWA (8)**: `operation_idempotency`, `notifications`, `notification_preferences`.

## Pruebas
`supabase/tests/*.test.ts` aplican todas las migraciones sobre PGlite con un shim de Supabase y
verifican aislamiento, roles, invitaciones y reseteos. Ver `docs/TESTING.md`.
