# Estado del proyecto

**Última actualización: 2026-12-03**

## Fase actual
Fases 0–3 completadas en código y pruebas (fase 3: **inventario**, diseñado para teléfono).
Siguiente: **fase 4 — proveedores y necesidades de compra**.

**Entorno de pruebas en marcha (2026-12-03):** GitHub privado al día; Supabase `kitchflow-test`
(Irlanda, Postgres 17) con migraciones 0001 y 0002 aplicadas sin errores, Edge Functions `join` y
`reset-password` desplegadas con sus secretos, registro público desactivado. Comprobado en real:
anónimo sin acceso a tablas ni RPC; `join` rechaza códigos falsos. La migración de pedidos
(fase 4) está en `supabase/wip/` hasta que pase sus pruebas.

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

## Últimas pruebas (2026-12-03)
- Unitarias 21 ✓ · Base de datos/seguridad (PGlite) 63 ✓ · E2E 51 ✓ (Pixel 7, iPhone 14 [Chromium],
  escritorio) · typecheck, lint, formato, build ✓.
- Revisión visual en móvil claro/oscuro: el botón flotante de "Revisión rápida" tapaba la columna
  de estados → movido a la cabecera.

## Revisiones Codex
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
- Impeccable: revisión final de diseño (finish reviewer) y `DESIGN.md` — tras la fase 4.
- Fase 4: proveedores, necesidades de compra automáticas sin duplicados, compartir pedido
  (portapapeles, Web Share, WhatsApp), recepciones que actualizan inventario.

## Problemas conocidos
- E2E de iPhone usan Chromium con perfil de iPhone (no WebKit); prueba en iPhone real pendiente.
- Concurrencia real multi-sesión no probada (PGlite usa una conexión); razonada con bloqueos de fila.

## Siguiente acción
1. Propietario: arreglar el token de GitHub (2 comandos en `docs/DEPLOYMENT.md` §1) y crear el
   proyecto Supabase de pruebas.
2. Claude: push, validación en Supabase real, fase 4.
