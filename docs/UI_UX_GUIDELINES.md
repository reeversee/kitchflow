# Pautas de pantalla (UI/UX)

Cómo se construye una pantalla de KitchFlow. Tokens y componentes: `docs/DESIGN_SYSTEM.md`.

## Principios
1. **Teléfono primero**, una mano, luz fuerte, prisa, guantes: lo importante arriba, objetivos
   ≥ 44 px, campos ≥ 16 px, nada que dependa de hover.
2. **Una tarea por pantalla.** Título claro (28/32 px) y una acción principal; el resto, discreto.
3. **Calma.** Superficies blancas sobre gris claro, sin bordes, una sombra mínima. Una tarjeta
   nunca dentro de otra: dentro de una superficie se separa con líneas finas (`divide-y`).
4. **Estado = texto + forma (+ color).** Nunca solo color. Tintes de módulo solo identifican.
5. **Reversible antes que confirmar.** Lo que se puede deshacer usa toast con «Deshacer»; solo lo
   destructivo pide confirmación.
6. **Honestidad.** Sin datos inventados; un módulo sin construir muestra «Próximamente».

## Estructura de una pantalla
Título (+ subtítulo opcional) → filtros/segmentado → contenido agrupado con encabezados de sección
(`text-sm font-semibold`, 4 px de sangría) → acciones secundarias al final. Acción de crear: botón
suave redondo en la cabecera; en móvil, si el título no cabe en una línea, solo icono (con texto
`sr-only`). Sin botones flotantes.

## Patrones
- **Inicio**: fecha + saludo → turno de hoy → progreso del día (anillo + pendientes/retrasos) →
  atención (stock) → tareas → acciones rápidas → módulos. El orden se adapta al rol (cocinero:
  tareas primero; jefes: stock primero).
- **Listas**: `ListRow` con `ModuleIcon` o miniatura de categoría, título, detalle (en `danger` si
  vence), chevron si navega.
- **Inventario**: buscador, chips (Todos · Agotados · Queda poco · Sin revisar · Favoritos),
  grupos por categoría, estado rápido de un toque, editor en hoja inferior, deshacer.
- **Checklists**: casillas grandes (32 px, fila ≥ 64 px), «Por hacer» arriba y «Hechas» abajo,
  barra de progreso, quién y cuándo en cada paso (trazabilidad).
- **Pedidos**: lista de compra agrupada por proveedor → preparar → vista previa del mensaje →
  copiar/compartir. El pedido se envía fuera (WhatsApp, etc.); la app no compra.
- **APPCC**: campo numérico grande, límites visibles, fuera de rango exige acción correctora.
- **Recetas**: escalado de raciones y modo cocina (texto grande, casillas por ingrediente y paso).
- **Formularios**: etiqueta encima, ayuda debajo, error en texto `danger` con `role="alert"`;
  teclado adecuado (`inputMode`), botón principal al final, ancho completo en móvil.

## Estados especiales
Vacío (`EmptyState`: icono en `primary-soft`, qué aparecerá y cómo añadirlo) · cargando
(`Skeleton`, nunca spinners a pantalla completa salvo el arranque) · sin conexión (franja
`warning-soft` arriba + «Cambios en este dispositivo») · pendiente de sincronizar (`SyncMark`) ·
conflicto (aviso con las dos versiones) · sin permiso / no encontrado (`StatePage`) · error
(`Alert danger` + reintentar) · actualización disponible (aviso con botón, nunca recarga sola).

## Responsive
Probado a 320, 375, 390, 430, 768, 1024 y 1440 px. Contenido a una columna hasta 1024; desde
1024 sidebar fija y ancho de lectura limitado. Nada debe desbordar horizontalmente salvo las
filas de chips (desplazables, sin barra visible).

## Comprobación antes de dar una pantalla por buena
Capturas `SCREENS=1 npx playwright test screens` (claro y oscuro, móvil y escritorio) ·
`npm run test:a11y` · revisar textos largos en italiano · modo oscuro · zoom de texto 200 %.
