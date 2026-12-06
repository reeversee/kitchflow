# Licencias de recursos visuales

Todo recurso se sirve desde el propio dominio (sin CDN ni peticiones a terceros) y funciona sin
conexión. Antes de añadir uno: comprobar la licencia, que no tenga scripts ni referencias externas
(SVG) y apuntarlo aquí. Coste: 0 €.

| Recurso | Autor | Licencia | Origen | Archivos locales | Modificado | Fecha |
|---|---|---|---|---|---|---|
| Logotipo KitchFlow (isotipo, horizontal, mono, iconos PWA) | KitchFlow (creación propia) | Propietario del proyecto | — | `public/assets/brand/*.svg`, `public/favicon.svg`, `public/icons/*`, `public/apple-touch-icon.png`, `scripts/icon-*.svg` | — | 2026-12-06 |
| Fluent Emoji (estilo *Flat*), 21 iconos de categoría | Microsoft Corporation | MIT (texto completo en `public/assets/categories/LICENSE-fluentui-emoji.txt`) | https://github.com/microsoft/fluentui-emoji (`assets/<Nombre>/Flat/`) | `public/assets/categories/*_flat.svg` | No (archivos tal cual) | 2026-12-06 |
| Inter Variable | Rasmus Andersson | SIL Open Font License 1.1 | npm `@fontsource-variable/inter` | Empaquetada por Vite en `dist/assets` (subconjuntos latinos) | No | Desde la fase 1 |
| Lucide (iconos de interfaz) | Lucide contributors | ISC | npm `lucide-react` | Incluidos en el JS (solo los iconos usados) | No | Desde la fase 1 |
| Ilustración de bienvenida | KitchFlow (creación propia, SVG + iconos Lucide) | Propietario del proyecto | — | `src/features/auth/WelcomeIllustration.tsx` | — | 2026-12-06 |

Iconos de categoría usados: cut_of_meat, fish, leafy_green, red_apple, cheese_wedge, egg,
spaghetti, cooked_rice, bread, hot_pepper, canned_food, ice, jar, pot_of_food, olive, peanuts,
sponge, cup_with_straw, shortcake, shrimp, package. Se asignan por palabras clave del nombre de la
categoría (es/it) en `src/features/inventory/categoryArt.ts`; si no hay coincidencia se muestra el
icono neutro de Lucide.

## Estructura de carpetas
- `public/assets/brand/` — logotipos (SVG es el formato principal).
- `public/assets/categories/` — Fluent Emoji de categorías + su licencia.
- Iconos de interfaz (Lucide) y fuentes (Inter) viven en `node_modules` y los empaqueta Vite; las
  ilustraciones son componentes SVG en código (tematizables con los tokens, claro y oscuro).
- Carpetas `ingredients/`, `illustrations/`, `onboarding/`, `empty-states/`: se crearán cuando
  exista el primer recurso real que las necesite (sin carpetas vacías ni imágenes de relleno).
