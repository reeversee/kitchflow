# Pruebas

```bash
npm run check        # typecheck + lint + formato + unit + db + build + presupuesto de bundle (antes de cada commit)
npm run test:unit    # Vitest + Testing Library (jsdom)
npm run test:db      # migraciones + RLS sobre PGlite (sin Docker)
npm run test:e2e     # Playwright: build --mode e2e + preview + API simulada (Chromium)
npm run test:a11y    # WCAG 2.2 AA (axe-core) + objetivos táctiles de 44 px en todas las pantallas, claro y oscuro (también en CI)
npm run test:compat  # las pruebas clave en WebKit (Safari) y Firefox reales (Firefox solo en CI)
COMPAT=1 npx playwright test --project=webkit --workers=1   # en el PC del propietario: varios WebKit a la vez agotan la memoria
PERF=1 npx playwright test perf --project=mobile --workers=1   # LCP en 4G / 4G lento con CPU 4× más lenta
SCREENS=1 npx playwright test screens --project=mobile --project=desktop   # capturas de diseño en .impeccable/review/
SHOTS=team,settings npm run test:a11y   # solo algunas pantallas (también vale para SCREENS)
A11Y=1 A11Y_REPORT=a11y.jsonl npx playwright test a11y --project=mobile   # informe sin fallar (auditorías)
```

## Capas

| Capa | Dónde | Qué cubre |
|---|---|---|
| Unitarias | `src/**/*.test.ts(x)` | permisos, paridad es/it (claves e interpolaciones), esquemas Zod, formatos de código, zonas horarias con DST, estados de invitación, accesibilidad de `Field` |
| Base de datos / seguridad | `supabase/tests/*.test.ts` | aplica **todas** las migraciones sobre PGlite con un shim de Supabase (roles `anon`/`authenticated`/`service_role`, `auth.uid()` desde claims, privilegios por defecto de Supabase). Aislamiento entre restaurantes, escalada de privilegios, escrituras directas bloqueadas, invitaciones (uso único, caducadas, revocadas, multiuso, reutilización, fuerza bruta), bajas, reseteos (autoridad, revalidación, dos fases, códigos concurrentes) |
| Auditoría del esquema | `supabase/tests/audit.test.ts` | reglas que deben cumplir **todas** las tablas y funciones: RLS, nada para anónimos (tablas, columnas, secuencias, funciones), lista revisada de columnas escribibles y de funciones llamables, claves ajenas con el restaurante emparejado, `search_path`, sin SQL dinámico, vistas `security_invoker`, `auth.uid()` evaluado una vez, sin índices duplicados ni Realtime |
| Volumen | `supabase/tests/performance.test.ts` | un año de un restaurante grande (55 000 movimientos, 8 760 temperaturas, 29 200 entradas de auditoría…): las consultas de las pantallas usan índices; tamaño de la copia con historial reducido |
| Validación Edge | `supabase/tests/validation.test.ts` | normalización de códigos, correo, contraseña, payloads |
| End-to-end | `e2e/*.spec.ts` | bienvenida → login → dashboard; credenciales erróneas; alta por invitación (enlace con `#código`); código inválido; admin crea invitación; usuario sin restaurante; cambio a italiano; módulo en desarrollo honesto; 404. En **Pixel 7, iPhone 14 (motor Chromium) y escritorio 1440 px** |
| Accesibilidad | `e2e/a11y.spec.ts` + `npm run test:a11y` | cada pantalla de `e2e/support/screens.ts` (67, con hojas y estados abiertos) en claro y oscuro, móvil y escritorio: reglas WCAG 2.0/2.1/2.2 A y AA de axe-core (contraste, nombres, roles, ARIA…) y, en móvil, que todo control mida ≥ 44 × 44 px (los enlaces dentro de una frase quedan exentos). Una pantalla nueva se añade a `screens.ts` y queda cubierta por capturas y accesibilidad |
| Compatibilidad | `e2e/compat.spec.ts` + `npm run test:compat` | navegador demasiado antiguo (mensaje en vez de app rota), versión y búsqueda de actualizaciones, pantalla no guardada sin conexión, instrucciones dentro de Instagram/WhatsApp; acceso, inventario, tareas, APPCC y sin conexión en **WebKit real** (y Firefox en CI). Ver `docs/COMPATIBILITY.md` |

### Por qué PGlite
Decisión del propietario: sin Docker. PGlite es Postgres real compilado a WASM; las políticas RLS,
`SET ROLE`, `SECURITY DEFINER` y los grants se comportan como en Postgres. Comprobado que el arnés
detecta regresiones (una prueba de mutación que desactiva RLS hace fallar el aislamiento).
**Límites**: una sola conexión (no prueba concurrencia real; los bloqueos se razonan y revisan) y
versión PG 19 frente a PG 15/17 en Supabase (no usar funciones nuevas). Toda migración se aplica
primero al proyecto Supabase de **pruebas** antes de producción.

### Por qué API simulada en E2E
Para que el CI funcione sin proyecto en la nube. El mock (`e2e/support/mock-api.ts`) solo imita la
**forma** de las respuestas; la autorización real se prueba en SQL.

## Pruebas manuales antes de cada lanzamiento
No se afirma compatibilidad con un dispositivo solo porque funcione en un emulador.

- [ ] iPhone real (Safari): instalar en pantalla de inicio, abrir, safe areas, teclado sobre campos, hoja inferior.
- [ ] Android real (Chrome): instalar, abrir, botón atrás, modo oscuro.
- [ ] Escritorio (Chrome/Edge): sidebar contraíble, selector de restaurante, teclado (Tab/Esc).
- [ ] Alta real con invitación contra Supabase de pruebas; reseteo con código; baja de empleado.
- [ ] Sin conexión (modo avión): marcar stock, un paso de checklist y una temperatura; ver «Pendiente de enviar»; volver a conectar y comprobar que se envían una sola vez.
- [ ] Lector de pantalla: VoiceOver (iPhone) y TalkBack (Android) en login, inventario (cambiar un estado), una hoja inferior y el calendario de horarios.
- [ ] Actualización: desplegar nueva versión → aviso "Hay una nueva versión" → Actualizar.

## Registro de ejecuciones
| Fecha | Resultado |
|---|---|
| 2026-12-03 (fase 2) | Unit 15 ✓ · DB 39 ✓ · E2E 27 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-03 (fase 3) | Unit 21 ✓ · DB 63 ✓ · E2E 51 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 4) | Unit 25 ✓ · DB 88 ✓ · E2E 69 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 5) | Unit 26 ✓ · DB 100 ✓ · E2E 84 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 6a) | Unit 41 ✓ · DB 120 ✓ · E2E 105 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 6b) | Unit + DB 179 ✓ (21 ficheros) · E2E 129 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 7a) | Unit + DB 192 ✓ (23 ficheros) · E2E 147 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 7b) | Unit + DB 212 ✓ (25 ficheros) · E2E 174 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 7c) | Unit + DB 225 ✓ (27 ficheros) · E2E 195 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-04 (fase 7d) | Unit + DB 233 ✓ (29 ficheros) · E2E 210 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-05 (fase 8a) | Unit + DB 248 ✓ (31 ficheros; BD con 4 procesos a la vez para no agotar memoria) · E2E 222 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-05 (fase 8b) | Unit + DB 279 ✓ (34 ficheros; BD con 2 procesos) · E2E 249 ✓ (3 perfiles, incl. sin conexión con `setOffline`) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-05 (fase 8c) | Unit + DB 285 ✓ (36 ficheros) · E2E Chromium 261 ✓ (3 perfiles) · **WebKit 40 ✓** (2 omitidas: necesitan Service Worker) · Firefox solo en CI · build ✓ · lint/format/typecheck ✓ |
| 2026-12-05 (fase 9a) | Unit + DB 324 ✓ (41 ficheros; incl. copia → cifrado → restauración con manifiesto) · E2E Chromium 276 ✓ (3 perfiles) · build ✓ · lint/format/typecheck ✓ |
| 2026-12-05 (fase 9b) | Unit + DB 352 ✓ (44 ficheros; incl. auditoría del esquema y volumen de un año) · E2E Chromium 279 ✓ (3 perfiles) · presupuesto de bundle ✓ · LCP 4G 1,3–1,7 s ✓ · build ✓ · lint/format/typecheck ✓ |
| 2026-12-05 (fase 9c) | Unit + DB 352 ✓ (44 ficheros) · E2E Chromium 279 ✓ (3 perfiles) · **Accesibilidad 264 ✓** (67 pantallas, claro/oscuro, móvil/escritorio; WCAG 2.2 AA y 44 px) · WebKit 41 ✓ · LCP 4G 1,2–1,6 s ✓ · presupuesto de bundle ✓ · build ✓ · lint/format/typecheck ✓ |
