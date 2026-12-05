# KitchFlow

**Kitchen management, simplified.**

Aplicación web progresiva (PWA) para organizar la cocina de un restaurante: inventario,
necesidades de compra, tareas, limpieza, seguridad alimentaria (APPCC), recetas, incidencias y
horarios. Se instala desde el navegador en iPhone, Android y ordenador. Coste operativo objetivo:
**0 €/mes**.

> Estado actual y siguiente paso: [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)

## Puesta en marcha (desarrollo)

Requisitos: Node.js 22 o superior, npm y Git.

```bash
npm install
```

```bash
cp .env.example .env.local
```

Rellena `.env.local` con la URL y la clave pública (anon) de tu proyecto Supabase
(ver [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)). Sin estos valores la app arranca y muestra una
pantalla explicando qué falta.

```bash
npm run dev
```

## Comprobaciones

```bash
npm run check
```

Ejecuta typecheck, lint, formato, pruebas unitarias, pruebas de seguridad de la base de datos
(PGlite, sin Docker), build de producción y presupuesto de tamaño. Las pruebas end-to-end y de
accesibilidad (la primera vez: `npx playwright install chromium`):

```bash
npm run test:e2e
```

```bash
npm run test:a11y
```

Todas se ejecutan también en GitHub Actions en cada push; detalles en
[`docs/TESTING.md`](docs/TESTING.md).

## Estructura

```
src/app            router, providers, registro de módulos
src/components     sistema de diseño (ui), layout y estados del sistema
src/features       una carpeta por funcionalidad (auth, team, settings…)
src/lib            supabase, i18n, permisos, tema, formato
src/locales        es.ts (fuente) e it.ts
supabase/          migraciones SQL, Edge Functions, pruebas SQL/RLS, seed de demo
docs/              documentación del producto, arquitectura, seguridad, despliegue…
e2e/               pruebas Playwright
```

## Documentación

| Tema | Documento |
|---|---|
| Producto y alcance | [docs/PRODUCT.md](docs/PRODUCT.md) |
| Arquitectura | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Base de datos | [docs/DATABASE.md](docs/DATABASE.md) |
| Permisos por rol | [docs/PERMISSIONS.md](docs/PERMISSIONS.md) |
| Seguridad | [docs/SECURITY.md](docs/SECURITY.md) |
| Privacidad (RGPD) | [docs/PRIVACY.md](docs/PRIVACY.md) |
| Sistema de diseño | [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) |
| Pruebas | [docs/TESTING.md](docs/TESTING.md) |
| Despliegue | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Copias de seguridad | [docs/BACKUP.md](docs/BACKUP.md) |
| Costes y cuotas gratuitas | [docs/COSTS.md](docs/COSTS.md) |
| Decisiones técnicas | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Hoja de ruta | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Mantenimiento | [docs/MAINTENANCE.md](docs/MAINTENANCE.md) |
| Guía de uso | [docs/USER_GUIDE.md](docs/USER_GUIDE.md) |

## Nombre

"KitchFlow" es un nombre de trabajo. Antes de un lanzamiento comercial público hay que comprobar su
disponibilidad legal y comercial (marcas registradas, dominios).
