# Hoja de ruta

Prioridad: entregar una versión **utilizable de inventario, pedidos y tareas** antes de los
módulos secundarios. Un módulo no se marca como terminado hasta cumplir la *Definition of Done*
(funciona, UI completa, errores y vacíos, permisos en BD, validación, pruebas, documentado,
compila, móvil, sin costes).

| Fase | Contenido | Estado |
|---|---|---|
| 0 · Auditoría y preparación | Entorno, cuotas verificadas, arquitectura, documentación, Git | ✅ 2026-12-03 |
| 1 · Fundamentos | Vite/React/TS, lint/test, sistema de diseño, layouts, navegación, claro/oscuro, PWA inicial, i18n es/it | ✅ 2026-12-03 |
| 2 · Auth y multirrestaurante | Migración base, RLS, invitaciones, roles, reseteo sin correo, onboarding, equipo, configuración, pruebas de seguridad, revisión Codex | ✅ validado en Supabase real 2026-12-03 |
| 3 · Inventario | Categorías, ubicaciones, unidades, productos, stock rápido y exacto, movimientos atómicos e idempotentes, revisión rápida, búsqueda, historial, favoritos, dashboard con datos reales | ✅ validado en Supabase real 2026-12-03 |
| 4 · Proveedores y pedidos | Proveedores, necesidades automáticas/manuales sin duplicados, agrupación, revisión, compartir (portapapeles, Web Share, WhatsApp), recepciones parciales | ✅ 2026-12-04 |
| 5 · Organización operativa | Motor de tareas recurrentes, mise en place, checklists, limpieza, dashboard operativo con datos reales | ✅ 2026-12-04 |
| 6 · Seguridad alimentaria | 6a temperaturas APPCC, acciones correctoras, incidencias · 6b lotes y caducidades (FEFO), retiradas con merma, alérgenos (14 UE) verificados | ✅ 2026-12-05 |
| 7 · Gestión avanzada | 7a ✅ mermas (motivos, stock atómico, estadísticas por motivo/producto) · 7b ✅ recetario (versiones, escalado, subrecetas sin ciclos, alérgenos heredados con revisión, modo cocina) · 7c ✅ horarios (semana/mes, turnos partidos y nocturnos con cambio de hora, turnos tipo, copiar y publicar semana, avisos de cambios, visibilidad configurable) · 7d ✅ estadísticas (periodo hoy/semana/mes/fechas, filtros por categoría/zona/proveedor, CSV/JSON/imprimir, solo datos reales) | ✅ |
| 8 · PWA avanzada | 8a ✅ centro de notificaciones internas (campana, preferencias, sin duplicados, una por tipo y día) · 8b ✅ sin conexión: copia local por usuario, cola idempotente con referencia de concurrencia, conflictos visibles · 8c ✅ instalación por navegador, actualizaciones controladas, aviso de navegador antiguo, pruebas en WebKit y Firefox · Web Push solo si es sostenible (descartado por ahora, ver DECISIONS) | ✅ |
| 9 · Producción | 9a ✅ copia semanal cifrada de toda la BD (repositorio privado) con comprobación de restauración, copia del restaurante (JSON con huella) y hojas de cálculo, importación de productos/proveedores · 9b ✅ auditoría de seguridad (reglas comunes comprobadas en pruebas, CSP fijada al proyecto) y rendimiento (un año de datos, presupuesto de bundle y LCP medidos, historial en la copia, italiano bajo demanda) · 9c ✅ auditoría de diseño y accesibilidad (WCAG 2.2 AA y 44 px comprobados en cada pantalla, claro y oscuro, también en CI), pruebas completas, documentación y despliegue final | ✅ 2026-12-05 |
| 10 · Prueba real | Equipo real, inventario y proveedores reales, instalación en móviles, feedback | |

## Ideas aparcadas (requieren decisión del propietario)
- Correo transaccional gratuito (Gmail SMTP / Brevo) para recuperación autónoma de contraseña.
- Comprobación legal/comercial del nombre "KitchFlow" antes de un lanzamiento público.
