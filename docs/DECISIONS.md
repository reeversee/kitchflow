# Registro de decisiones (ADR ligero)

Formato: fecha · decisión · motivo · alternativas descartadas. Las decisiones del propietario
están marcadas **[Propietario]**.

### 2026-12-03 · Alta sin correo electrónico **[Propietario]**
- Cuentas creadas solo por la Edge Function `join` tras validar un código de invitación (que actúa
  como verificación de identidad). Registro público desactivado en Supabase Auth.
- Recuperación de contraseña: el admin (o el jefe, para cocineros) genera un código de un solo uso
  (30 min, 5 intentos) que el empleado canjea en "¿Has olvidado la contraseña?".
- Motivo: el SMTP gratuito de Supabase solo envía a miembros del equipo de Supabase (2/h). Evita
  depender de un proveedor de correo externo.
- Descartado (por ahora): SMTP de Gmail, Brevo. Se puede añadir correo más adelante sin rediseño.

### 2026-12-03 · Pruebas de base de datos con PGlite, sin Docker **[Propietario]**
- Las migraciones y políticas RLS se prueban en PGlite (Postgres compilado a WASM, solo npm) con
  un "shim" que emula roles y `auth.uid()` de Supabase (`supabase/tests/helpers/supabase-shim.sql`).
- Riesgo: diferencias entre PGlite (PG 19) y Supabase (PG 15/17). Mitigación: no usar funciones
  posteriores a PG 15; validar cada migración en el proyecto de pruebas de Supabase antes de
  producción (`docs/DEPLOYMENT.md`).

### 2026-12-03 · Español e italiano desde el inicio **[Propietario]**
- i18next con recursos tipados; `it.ts` debe cumplir el tipo de `es.ts` (paridad comprobada por
  TypeScript y por un test). Preferencia por usuario (`profiles.locale`), restaurante con idioma por
  defecto.

### 2026-12-03 · oxlint en lugar de ESLint
- La plantilla oficial de Vite 8 usa TypeScript 7 + oxlint. `typescript-eslint` 8.x solo admite
  TypeScript < 6.1, así que ESLint no podría analizar tipos. oxlint incluye reglas de hooks,
  jsx-a11y, import (ciclos) y vitest, y es mucho más rápido. Prettier se mantiene para el formato.

### 2026-12-03 · Funciones auxiliares de autorización en el esquema `private`
- `private.is_member`, `has_role`, etc. son SECURITY DEFINER para evitar recursión de RLS, y viven
  fuera de `public` para que PostgREST no las exponga como endpoints.

### 2026-12-03 · Escrituras sensibles solo vía RPC
- Membresías, invitaciones, roles y configuración del restaurante no tienen permisos de
  INSERT/UPDATE directos para `authenticated`; se modifican con RPCs que validan rol y pertenencia.
  Las funciones que registran intentos fallidos devuelven `{ok:false}` en lugar de lanzar excepción
  (una excepción desharía el registro y anularía el rate limiting).

### 2026-12-03 · Códigos con hash y alfabeto sin ambigüedades
- Invitaciones de 10 caracteres (≈50 bits) y reseteos de 8 (≈40 bits + caducidad + 5 intentos),
  alfabeto de 32 símbolos sin I/O/0/1. Solo se guarda SHA-256 del código normalizado; el código se
  muestra una vez. El enlace de invitación lleva el código en el fragmento `#` (no llega a logs).

### 2026-12-03 · Creación de restaurantes cerrada
- Solo usuarios en `platform_admins` (gestionado desde el editor SQL) pueden crear restaurantes,
  con límite de 5/día. Sin registro público ni suscripciones.

### 2026-12-03 · Native `<dialog>` para modales y hojas
- Foco atrapado, Esc, capa superior y fondo inerte nativos (Safari ≥ 15.4). Evita dependencias.
  Hoja inferior en móvil, diálogo centrado en escritorio.

### 2026-12-03 · Chunks de vendor y precache solo latino
- División en `vendor-react`, `vendor-router`, `vendor-supabase`, `vendor-forms` para que los
  despliegues no invaliden librerías. JS inicial ≈ 210 KB gzip. Las variantes cirílica/griega de
  Inter se excluyen del precache (se cargan solo si se necesitaran).

### 2026-12-03 · E2E con API simulada
- Playwright prueba la interfaz contra un mock de los endpoints de Supabase (`e2e/support`), para
  que el CI no necesite un proyecto en la nube. La autorización real se prueba en SQL (PGlite).
  Pruebas E2E contra Supabase real: manuales en el proyecto de pruebas hasta tener uno dedicado.

### 2026-12-03 · Tokens de color ajustados a WCAG AA
- `#E91E63` se mantiene como color de identidad (logo, marcas, formas grandes). Los botones usan
  `#D81B60` (4,95:1 con texto blanco); el texto fucsia en claro usa `#C2185B` y en oscuro `#F472B6`.
  Éxito/aviso oscurecidos para pasar 4,5:1 sobre sus fondos suaves.
