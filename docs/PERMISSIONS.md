# Matriz de permisos

Los permisos se aplican **en la base de datos** (RLS + comprobaciones de rol en RPC). La interfaz
(`src/lib/permissions.ts`) solo decide qué mostrar; ocultar un botón no es una medida de seguridad.

Leyenda: ✅ permitido · ❌ denegado · 🔸 con restricciones (ver nota) · ⏳ módulo aún no construido
(la fila define el permiso previsto).

## Organización (implementado — fase 2)

| Acción | Admin | Jefe de cocina | Cocinero | Dónde se aplica |
|---|---|---|---|---|
| Ver su(s) restaurante(s) | ✅ | ✅ | ✅ | RLS `restaurants_select` |
| Crear restaurante | 🔸¹ | ❌ | ❌ | RPC `create_restaurant` |
| Editar configuración, módulos, zona horaria | ✅ | ❌ | ❌ | RPC `update_restaurant` |
| Ver lista de equipo | ✅ (con e-mail) | ✅ (sin e-mail) | ❌ | RPC `list_members` |
| Ver nombres de compañeros | ✅ | ✅ | ✅ | RLS `profiles_select` |
| Crear / anular invitaciones | ✅ | ❌ | ❌ | RPC `create_invitation`, `revoke_invitation` |
| Cambiar roles | 🔸² | ❌ | ❌ | RPC `change_member_role` |
| Dar de baja | 🔸² | ❌ | ❌ | RPC `remove_member` |
| Código de recuperación de contraseña | ✅ (todos)³ | 🔸 solo cocineros³ | ❌ | RPC `create_password_reset_code` |
| Ver auditoría | ✅ | ❌ | ❌ | RLS `audit_select_admin` |
| Editar su propio perfil (nombre, idioma, tema) | ✅ | ✅ | ✅ | RLS + grant por columnas |
| Unirse a otro restaurante con código | ✅ | ✅ | ✅ | RPC `accept_invitation` |

1. Solo usuarios en `platform_admins` (se añaden por SQL). Máximo 5 restaurantes/día.
2. Nunca sobre sí mismo (no puede degradarse ni darse de baja, evita quedarse sin admin).
3. Nunca para sí mismo. El código caduca a los 30 min y se invalida tras 5 intentos fallidos.

## Operativa (implementado: inventario, pedidos, tareas, temperaturas, incidencias, caducidades, alérgenos y mermas; resto previsto)

| Acción | Admin | Jefe | Cocinero |
|---|---|---|---|
| Consultar inventario (RLS `products_select`, vista `product_stock`) | ✅ | ✅ | ✅ |
| Actualizar stock rápido/exacto, recuentos, salidas, mermas, traslados (RPC `set_quick_status`, `record_stock_movement`) | ✅ | ✅ | ✅ |
| Crear/editar/archivar productos, categorías, ubicaciones y unidades (RLS por rol) | ✅ | ✅ | ❌ |
| Proponer productos para pedido | ✅ | ✅ | ✅ |
| Revisar necesidades, confirmar pedido realizado, registrar recepción | ✅ | ✅ | ❌ |
| Gestionar proveedores | ✅ | ✅ | ❌ (consulta ✅) |
| Crear elaboraciones, tareas, checklists; asignar | ✅ | ✅ | ❌ |
| Completar tareas/checklists, registrar elaboraciones | ✅ | ✅ | ✅ |
| Registrar temperaturas, limpieza, caducidades | ✅ | ✅ | ✅ |
| Configurar equipos y límites APPCC, revisar medidas correctivas (RLS `haccp_equipment`, RPC `review_corrective_action`) | ✅ | ✅ | ❌ |
| Corregir una temperatura (registro nuevo con motivo; RPC `correct_temperature`) | ✅ | ✅ | solo las suyas |
| Exportar temperaturas del mes (CSV en el dispositivo) | ✅ | ✅ | ❌ |
| Registrar lotes, abrir envase (fecha igual o más corta), gastado, retirar (con merma si stock exacto) (RPC `create_lot`, `open_lot`, `finish_lot`) | ✅ | ✅ | ✅ |
| Corregir fecha de un lote (RPC `change_lot_expiry`, con motivo) | ✅ | ✅ | solo adelantarla |
| Alargar una fecha, cambiar caducidad ↔ consumo preferente, reactivar un lote cerrado (`reopen_lot`) | ✅ | ✅ | ❌ |
| Verificar alérgenos de un producto (RPC `set_product_allergens`) | ✅ | ✅ | ❌ (consulta ✅) |
| Registrar mermas, con descuento de stock si es exacto (RPC `record_waste`) | ✅ | ✅ | ✅ |
| Anular una merma con motivo y devolver el stock (RPC `void_waste`) | ✅ | ✅ | solo las suyas, el mismo día |
| Gestionar motivos de merma (RLS `waste_reasons`) | ✅ | ✅ | ❌ (consulta ✅) |
| Consultar recetas, escalar, modo cocina, compartir/imprimir, favoritas propias (RLS `recipe_favorites`) | ✅ | ✅ | ✅ |
| Crear y editar recetas (nueva versión), archivar/recuperar (RPC `save_recipe`, `set_recipe_archived`) | ✅ | ✅ | ❌ (consulta ✅) |
| Revisar alérgenos de una receta (RPC `review_recipe_allergens`) | ✅ | ✅ | ❌ (consulta ✅) |
| Comunicar incidencias | ✅ | ✅ | ✅ |
| Gestionar incidencias (asignar, prioridad, cualquier estado, cerrar) | ✅ | ✅ | ❌ (si la tiene asignada: en curso / resuelta) |
| Gestionar y publicar horarios, turnos tipo y visibilidad (RPC `set_schedule_entry`, `copy_schedule_week`, `publish_schedule_week`, `set_schedule_visibility`; RLS `shift_templates`) | ✅ | ✅ | ❌ |
| Ver borradores de horario | ✅ | ✅ | ❌ |
| Ver su horario publicado y sus avisos (RPC `ack_schedule_notices`) | ✅ | ✅ | ✅ |
| Ver el horario publicado del equipo | ✅ | ✅ | si el restaurante lo permite (por defecto sí) |
| Estadísticas e informes exportables (RPC `report_overview`, con invocador: solo cifras que RLS deja ver, más comprobación de rol) | ✅ | ✅ | ❌ |
| Copia completa del restaurante y hojas de cálculo (RPC `export_restaurant`; queda en auditoría; máx. 10/hora) | ✅ | ❌ | ❌ |
| Importar productos y proveedores desde CSV (RPC `import_catalog`: vista previa validada en servidor, todo o nada) | ✅ | ✅ | ❌ |
| Ver y marcar como leídas sus notificaciones (RLS: solo las propias; RPC `mark_notifications_read`, `refresh_notifications`) | ✅ | ✅ | ✅ |
| Avisos de stock, compras, tareas vencidas y temperaturas | ✅ | ✅ | ❌ |
| Avisos de caducidades, sus elaboraciones/tareas, incidencias asignadas o resueltas y horario | ✅ | ✅ | ✅ |
| Preferencias de notificaciones propias (RPC `set_notification_preference`; solo tipos de su rol) | ✅ | ✅ | ✅ |
| Exportar datos / copias | ✅ | ❌ | ❌ |

Cada módulo nuevo añadirá sus políticas RLS y pruebas por rol que reflejen esta tabla.
