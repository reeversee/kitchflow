# Estado del proyecto

**Última actualización: 2026-12-03**

## Fase actual
Fases 0, 1 y 2 completadas en código y pruebas. **Bloqueo externo**: para desplegar y probar
contra una base de datos real hace falta que el propietario cree el proyecto Supabase de pruebas
(`docs/DEPLOYMENT.md` §2). Mientras tanto se puede avanzar con la fase 3 (inventario) en local.

## Completado
- Entorno verificado: Node 24, npm 11, Git, Codex CLI 0.167 (con sesión), Impeccable 4.6.
  Sin Docker / Supabase CLI / GitHub CLI (no necesarios; Supabase CLI se usa vía `npx`).
- Cuotas gratuitas verificadas en fuentes oficiales (`docs/COSTS.md`).
- Proyecto React 19 + Vite 8 + TS 7 estricto + Tailwind 4, oxlint, Prettier, Vitest, Playwright.
- Sistema de diseño (tokens claro/oscuro con contraste AA, 18 componentes), logotipo e iconos PWA.
- Shell responsive: sidebar contraíble (escritorio), barra superior + navegación inferior (móvil),
  filtrado por rol y módulos activos; páginas honestas para módulos en desarrollo.
- i18n completo **español + italiano** con paridad comprobada.
- PWA: manifest, service worker con actualización controlada, precache, instrucciones de instalación,
  aviso sin conexión, safe areas.
- Base de datos fase 2: perfiles, restaurantes, membresías, invitaciones con hash, canjes,
  códigos de reseteo, rate limiting, auditoría, RLS + RPC.
- Edge Functions `join` (alta solo con invitación) y `reset-password` (código emitido en la app).
- Pantallas: bienvenida, login, alta por invitación, recuperación, configuración inicial del
  restaurante, sin acceso/canjear código, dashboard (sin métricas inventadas), equipo, invitaciones,
  configuración, perfil, Tareas/Más (móvil), 404, acceso denegado, error, configuración pendiente.
- CI de GitHub Actions, cabeceras de seguridad/caché para Cloudflare, datos de demo separados.
- Documentación permanente completa.

## Últimas pruebas (2026-12-03)
- Unitarias: 15 ✓ · Base de datos/seguridad (PGlite): 39 ✓ · E2E: 27 ✓ (Pixel 7, iPhone 14
  [Chromium], escritorio) · typecheck, lint, formato y build ✓ · `npm audit`: 0 vulnerabilidades.
- Revisión visual (capturas móvil/escritorio, claro/oscuro): corregido margen lateral en móvil,
  indicadores invisibles en sidebar, espaciado de interruptores.

## Revisión Codex (2026-12-03) — migración, Edge Functions, cliente
| # | Severidad | Hallazgo | Estado |
|---|---|---|---|
| 1 | Alta | Reseteo de cuentas que también pertenecen a otro restaurante (toma de cuenta cruzada) | ✅ Corregido + pruebas |
| 2 | Alta | Códigos de reseteo seguían válidos tras cambios de rol/baja | ✅ Revalidación al canjear + invalidación + pruebas |
| 3 | Media | Emisión concurrente dejaba dos códigos vivos | ✅ Índice único parcial + bloqueo consultivo + prueba |
| 4 | Media | Rate limit no atómico | ✅ `pg_advisory_xact_lock` por sujeto |
| 5 | Media | Cuenta huérfana si falla canje y borrado | ⚠️ Riesgo aceptado (sin acceso a datos por RLS); error registrado; limpieza documentada |
| 6 | Baja | Sondeo de correos con un código válido | ✅ Intentos de alta medidos (10/h por cliente) |
| 7 | Baja | Fallo de Auth consumía el código | ✅ Canje en dos fases con liberación |
| 8 | Baja | Límite de 4 KB eludible sin Content-Length | ✅ Lectura en streaming con límite |

## Pendiente
- Propietario: crear repositorio privado en GitHub (para subir el código), cuenta y proyecto
  Supabase de pruebas, cuenta de Cloudflare (guía en `docs/DEPLOYMENT.md`).
- Validar la migración en Supabase real (PG 15/17) y las Edge Functions desplegadas.
- Impeccable: revisión final de diseño y `DESIGN.md` tras la fase 3 (cuando haya pantallas
  operativas que revisar).
- Fase 3 — Inventario (siguiente).

## Problemas conocidos
- E2E de iPhone usan el motor Chromium con perfil de iPhone (no WebKit real); la prueba en
  dispositivo iOS real sigue pendiente.
- Los textos del logotipo horizontal dependen de la fuente Inter (convertir a trazados para impresión).

## Decisiones importantes
Ver `docs/DECISIONS.md` (alta sin correo, PGlite sin Docker, es+it, oxlint, RPC para escrituras
sensibles, creación de restaurantes cerrada).

## Siguiente acción
1. Propietario: GitHub privado + Supabase (pruebas) + Cloudflare.
2. Claude: fase 3 — migración de inventario (categorías, ubicaciones, unidades, productos,
   balances con versión, movimientos inmutables idempotentes) + RLS + pruebas, luego UI de
   inventario y revisión rápida.
