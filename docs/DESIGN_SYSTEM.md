# Sistema de diseño · Soft Flow

Fuente de verdad: `src/styles/index.css` (tokens) y `src/components/ui` (componentes). Este
documento explica el porqué; si difiere del código, manda el código. Referencia viva (solo en
desarrollo): `npm run dev` → `/dev/design`. Marca: `docs/BRAND_GUIDELINES.md`. Pautas de pantalla:
`docs/UI_UX_GUIDELINES.md`. Licencias de recursos: `docs/ASSET_LICENSES.md`.

## Dirección
Producto de trabajo (modo "Operate"): la herramienta desaparece en la tarea. **Soft Flow**: calma,
superficies suaves sin bordes visibles, mucho aire, color de marca solo donde hay intención y un
tinte por módulo para orientarse de un vistazo. Fuera: neón, degradados, glassmorphism, sombras
pesadas, tarjetas anidadas, cabeceras de marketing, exceso de badges, emojis como iconos de
navegación. Escena física: cocina con luz intensa → **claro como referencia**, oscuro de la misma
calidad; el usuario elige sistema/claro/oscuro y se aplica antes del primer pintado
(`public/theme-boot.js`, sin parpadeo).

## Color (tokens semánticos)
| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `bg` | #F5F5F7 | #141416 | Fondo de página |
| `surface` | #FFFFFF | #1E1E22 | Tarjetas, listas, hojas |
| `surface-2` | #F0F0F3 | #28282D | Pista de segmentados, botones de cantidad, hover |
| `sunken` | #E8E8ED | #101012 | Pulsado, skeleton |
| `raised` | #FFFFFF | #3A3A41 | Segmento seleccionado, ítem activo del sidebar |
| `border` / `border-strong` | #E5E5EA / #D2D2D8 | #34343A / #46464E | Separadores y pistas de progreso / contorno de campos |
| `fg` / `muted` / `subtle` | #202024 / #66666F / #6B6B74 | #F5F5F7 / #B0B0B8 / #8E8E96 | Texto principal / secundario / terciario |
| `primary` (+hover/active) | #C83B79 / #B22F69 / #9E2A5D | #E77EAC / #EE97BC / #D96C9C | Botón principal, foco, progreso |
| `primary-fg` | #FFFFFF | #141416 | Texto sobre `primary` (en oscuro el rosa es claro: texto oscuro, 6,99:1) |
| `primary-soft` / `-fg` | #F8E6EF / #B22F69 | #3A1B2A / #F2A9C9 | Selección, botón suave, chips activos |
| `accent` | #B22F69 | #E77EAC | Todo texto rosa (enlaces, acciones de texto) |
| `brand-accent` | #E48BB1 | #E77EAC | **Solo decorativo** (ilustraciones), nunca texto |
| `success` / `-soft` | #2F7049 / #DDEFE4 | #7CCB9A / #1B2E23 | Estado correcto |
| `warning` / `-soft` | #956016 / #FFF0D7 | #E9B460 / #33281A | Atención |
| `danger` / `-soft` | #B53645 / #FCE2E4 | #F08A95 / #3A1D22 | Error, fuera de rango, caducado |
| `info` / `-soft` | #4264A6 / #E4EAF9 | #93AEEA / #1D2640 | Información |
| `on-state` | #FFFFFF | #141416 | Texto sobre un relleno de estado sólido |

Los valores del brief que no llegaban a AA se ajustaron (enlaces → #B22F69, terciario → #6B6B74,
éxito → #2F7049). Todos los pares de texto ≥ 4,5:1, comprobados por `npm run test:a11y` en cada
pantalla, claro y oscuro. El color nunca es el único indicador: los estados llevan texto o icono.

### Tintes de módulo (identidad, nunca estado)
`--kf-tone-{pink,blue,peach,green,teal,coral,lavender,terracotta,amber}` y su `-fg`. Se usan solo
en `ModuleIcon` (cuadradito con icono Lucide). Asignación en `src/app/modules.tsx` (`tone`):
Inventario/Recetario/Notificaciones rosa · Pedidos/Proveedores azul · Mise en place melocotón ·
Checklists/Horarios verde · Limpieza turquesa · Caducidades/Incidencias coral · APPCC/Estadísticas
lavanda · Mermas terracota · Alérgenos ámbar. Un tinte coral no significa «peligro»: el peligro
siempre va con texto en `danger`.

## Tipografía
Inter Variable local (@fontsource, OFL). Escala (rem): 2xs 12 · xs 13 · sm 14 · base 16 · lg 17 ·
xl 20 · 2xl 22 · 3xl 28 · 4xl 32 px. Título de página `text-3xl` (28) en móvil y `lg:text-4xl` (32)
en escritorio, bold, tracking −0,025 em. Sección 20–22, componente 16–18, cuerpo 15–16, secundario
13–14, etiquetas 12–13. Campos ≥ 16 px (sin zoom en iOS). Cifras tabulares en datos.

## Espaciado, forma y elevación
Escala de 4 px. Radios: `sm` 8 · `md` 12 · `lg` 16 · `xl` 20 · `2xl` 24 px (botones 12–16, tarjetas
y listas 20, hojas 24 arriba). Sombras muy suaves (`xs`–`lg`, alfa 0,04–0,14): una tarjeta se separa
del fondo por superficie + `shadow-xs`, **sin borde**. Los estados que necesitan contorno
(vencido, caducado) usan un anillo interior `ring-1 ring-danger/40`, nunca un borde de color.
Los campos de formulario sí conservan contorno (`border-strong`): un campo debe parecer un campo.

## Movimiento
120–220 ms, `ease-out`: hoja 220 ms, toast 200 ms, pulsado `scale(0.98)`, barras de progreso
200 ms. Sin animaciones decorativas en bucle (salvo el latido del logo en la pantalla de carga).
`prefers-reduced-motion` las desactiva.

## Componentes (`src/components/ui`)
`Button` (primary, soft, secondary, ghost, danger · sm/md/lg · loading) · `IconButton` (circular,
etiqueta obligatoria) · `Field` · `Input`, `PasswordInput`, `Select`, `Textarea` · `SearchInput`
(relleno suave, botón borrar) · `QuantityInput` · `SegmentedControl` (radio group) · `Switch` ·
`Chip` (filtro, `aria-pressed`, check al seleccionar) · `Badge` · `Alert` · `Card`, `Section` ·
`ListRow` (fila de lista 56 px: icono, título, detalle, chevron si navega) · `ModuleIcon` ·
`ProgressBar`, `ProgressRing` · `Sheet` (hoja inferior / diálogo) · `ConfirmDialog` · `Toast` (con
deshacer) · `EmptyState`, `Skeleton`, `ListSkeleton` · `PageHeader` · `Isotype`, `Wordmark`.
Inventario: `LevelGauge` (tres barras), `StatusPill`, `StatusBadge` — forma + texto, nunca solo
color. Categorías del inventario con Fluent Emoji plano (`categoryArt.ts`).

Equivalencias con el brief: Checkbox → `role="checkbox"` grande en checklists/recetas · RadioGroup
→ `SegmentedControl` · BottomSheet/Dialog/Drawer → `Sheet` (`<dialog>` nativo) · NavigationBar →
`BottomNav` · Calendar/DatePicker/TimePicker → controles nativos del sistema (mejor teclado y
accesibilidad en móvil, cero dependencias) y la vista de mes propia de Horarios. `Tabs`/`Dropdown`
no se crean mientras ningún flujo los necesite (se usa `SegmentedControl` y `Select`).

## Navegación
- Móvil: barra superior (isotipo, restaurante, avisos, perfil) + barra inferior fija: Inicio ·
  Inventario · Tareas · Pedidos · Más. Activa: icono más grueso + texto semibold en `accent` (no
  solo color). Sin botones flotantes.
- Escritorio (≥ 1024 px): sidebar agrupada con `ModuleIcon` por módulo; activo = superficie
  elevada + semibold.
- Tareas y Más: listas agrupadas con el tinte de cada módulo.

## Accesibilidad (WCAG 2.2 AA)
- `npm run test:a11y` (axe-core) en todas las pantallas de `e2e/support/screens.ts`, claro y
  oscuro, móvil y escritorio, más la regla de **44 × 44 px** para todo control en móvil.
- Botones que en móvil se quedan en solo icono (p. ej. «Nueva elaboración») conservan el texto
  como `sr-only`: el nombre accesible no cambia.
- El texto visible forma parte del nombre accesible; foco visible (`ring` rosa); orden lógico.
- Lo que no cubre la herramienta se revisa a mano con VoiceOver/TalkBack (`docs/TESTING.md`).
