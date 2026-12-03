# Sistema de diseño

Fuente de verdad: `src/styles/index.css` (tokens) y `src/components/ui` (componentes). Este
documento explica el porqué; si difiere del código, manda el código.

## Dirección
Producto de trabajo (modo "Operate"): la herramienta desaparece en la tarea. Premium y sobrio,
inspirado en la calidad de Linear/Stripe sin copiarlos. Fucsia como identidad y acción principal,
no como decoración. Escena física: cocina con luz intensa y uso de un vistazo → **modo claro por
defecto, oscuro siguiendo al sistema** (o elección del usuario).

## Color (tokens semánticos, claro/oscuro)
| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `bg` | #F8F9FC | #101014 | Fondo de página |
| `surface` | #FFFFFF | #18181D | Tarjetas, hojas |
| `surface-2` | #F2F3F7 | #141418 | Sidebar, controles segmentados (segunda capa neutra) |
| `sunken` | #ECEEF3 | #0C0C0F | Hover/pressed, skeleton |
| `border` / `border-strong` | #E3E4EB / #CDD0D9 | #2A2A31 / #3B3B44 | Separadores / controles |
| `fg` / `muted` / `subtle` | #18181B / #5F5F6B / #8E8E99 | #FAFAFA / #A5A5B0 / #6B6B75 | Texto / secundario / deshabilitado |
| `brand` | #E91E63 | #E91E63 | Logo e identidad |
| `primary` (+hover/active) | #D81B60 | #D81B60 | Botón principal (blanco 4,95:1) |
| `accent` | #C2185B | #F472B6 | Enlaces y texto fucsia |
| `primary-soft` / `-fg` | #FDE8F0 / #AD1457 | #35131F / #F9A8D4 | Selección, nav activa, avatares |
| `success`, `warning`, `danger`, `info` (+`-soft`) | ver CSS | ver CSS | **Solo estados semánticos** |

Todos los pares de texto verificados ≥ 4,5:1 (AA). El color nunca es el único indicador: los
estados llevan texto o icono.

## Tipografía
Inter Variable alojada localmente (@fontsource, OFL), solo subconjuntos latinos en precache. Escala
fija en rem (ratio ≈ 1,15): 11 · 12 · 14 · 16 · 18 · 21 · 26 px. Títulos de página 26 px bold con
tracking −0,02 em. Campos de formulario ≥ 16 px (evita zoom en iOS). Cifras tabulares en datos.

## Espaciado, forma y elevación
Escala de 4 px (Tailwind). Radios: 6 · 10 · 14 · 20 px. Sombras con desplazamiento y desenfoque
suave (`xs` a `lg`), nunca halos de color. Separación entre filas con líneas finas, no tarjetas
anidadas (`Section`).

## Interacción
- Objetivos táctiles: botones 44–48 px, icon buttons 44 px, filas de lista ≥ 56 px.
- Movimiento 150–250 ms, `ease-out-expo`, solo para cambios de estado (hoja que sube, toast,
  sidebar). `prefers-reduced-motion` respetado.
- Modales: `<dialog>` nativo → hoja inferior en móvil, diálogo en escritorio. Confirmación solo
  para lo destructivo; lo reversible se deshace con un toast con acción.
- Superficies del navegador tematizadas: selección, caret, scrollbar, anillo de foco fucsia.

## Navegación
- Móvil: barra superior (isotipo, restaurante, perfil) + barra inferior: Inicio · Inventario ·
  Tareas · Pedidos · Más. Pestaña activa con píldora `primary-soft`.
- Escritorio (≥ 1024 px): sidebar agrupada (Operativa, Organización, Seguridad alimentaria,
  Conocimiento, Gestión, Configuración), contraíble, con selector de restaurante y perfil.
- Las opciones se filtran por rol y por módulos activos.

## Componentes
`Button` (primary, secondary, ghost, soft, danger · sm/md/lg · loading) · `IconButton` (etiqueta
obligatoria) · `Field` (label + hint + error con aria) · `Input`, `PasswordInput`, `Select`,
`Textarea` · `SegmentedControl` (radio group) · `Switch` · `Badge` (tonos) · `Card`, `Section` ·
`Alert` · `Sheet` · `ConfirmDialog` · `Toast` (con acción deshacer) · `EmptyState` · `Skeleton`,
`ListSkeleton` · `PageHeader` · `Isotype`, `Wordmark` · layout: `AppShell`, `Sidebar`, `TopBar`,
`BottomNav`, `AuthLayout`, `Avatar`, `RestaurantSwitcher` · `Chip` (filtro con `aria-pressed`) ·
`QuantityInput` (stepper de 56 px + teclado decimal, admite coma).

Propios del inventario: `LevelGauge` (tres barras: llenas = suficiente, una = queda poco,
vacías con borde = agotado, discontinuas = sin revisar), `StatusPill` (un toque cicla el estado)
y `StatusBadge`. Es la **firma visual de KitchFlow**: forma + texto, nunca solo color.

Pendientes (se crearán cuando un módulo los necesite, no antes): `DataTable`, `Tabs`, `Dropdown`,
`Tooltip`, `Calendar`, `DatePicker`.

## Logotipo
Monograma **K** cuya pata inferior es una curva de flujo, blanco sobre cuadrado redondeado fucsia.
Archivos en `src/assets/brand/`: `isotype.svg`, `isotype-mono.svg`, `logo-horizontal-{light,dark,mono}.svg`.
Iconos PWA generados con `npm run icons` (Playwright rasteriza los SVG): 192, 512, maskable 512
(glifo dentro de la zona segura del 80 %), apple-touch-icon 180, favicon 32.
Nota: el texto del logotipo horizontal usa la fuente Inter; para usos fuera de la app (impresión),
convertir el texto a trazados.
