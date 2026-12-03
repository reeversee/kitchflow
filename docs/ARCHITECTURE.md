# Arquitectura

## Visión general

```
 Navegador / PWA instalada                       Supabase (plan Free)
 ┌──────────────────────────────┐   HTTPS       ┌────────────────────────────────┐
 │ React SPA (Vite)             │──────────────▶│ PostgREST  /rest/v1            │
 │  · TanStack Query (caché)    │  anon key +   │   └─ PostgreSQL + RLS + RPC    │
 │  · i18next (es/it)           │  JWT usuario  │ Auth       /auth/v1            │
 │  · Service Worker (Workbox)  │               │ Edge Fns   /functions/v1       │
 │  · IndexedDB/Dexie (fase 8)  │               │   join · reset-password        │
 └──────────────────────────────┘               │   (usan service_role, servidor)│
        ▲ archivos estáticos                    └────────────────────────────────┘
 Cloudflare Pages (*.pages.dev, HTTPS, _headers)
```

- **Sin servidor propio.** Toda la lógica sensible vive en PostgreSQL (RLS + funciones RPC
  SECURITY DEFINER) o en Edge Functions mínimas que necesitan la clave de servicio (crear usuarios,
  cambiar contraseñas).
- **La clave `anon` es pública por diseño**; la seguridad la dan RLS y las RPC. La `service_role`
  solo existe como secreto en Edge Functions.

## Frontend

| Carpeta | Contenido |
|---|---|
| `src/app` | `App.tsx` (providers), `router.tsx` (rutas con carga diferida), `RouteGates.tsx` (público/protegido), `modules.tsx` (registro de módulos y navegación), `queryClient.ts` |
| `src/components/ui` | Sistema de diseño: Button, IconButton, Field, Input, Select, Textarea, PasswordInput, SegmentedControl, Switch, Badge, Card/Section, Alert, Sheet (dialog), ConfirmDialog, Toast, EmptyState, Skeleton, PageHeader, Logo |
| `src/components/layout` | AppShell, Sidebar (escritorio, contraíble), TopBar + BottomNav (móvil), AuthLayout, RestaurantSwitcher, Avatar |
| `src/components/system` | Estados: 404, acceso denegado, error de ruta, módulo en desarrollo, sin conexión, actualización disponible, instalación PWA, configuración pendiente |
| `src/features/<x>` | Una carpeta por funcionalidad: `api.ts` (acceso a datos), páginas y componentes propios |
| `src/lib` | `supabase.ts`, `i18n.ts`, `permissions.ts`, `theme.ts`, `format.ts`, `errors.ts`, `env.ts` |
| `src/locales` | `es.ts` (fuente) e `it.ts` (paridad tipada) |

### Flujo de sesión
1. `AuthProvider` lee la sesión de Supabase (localStorage `kitchflow.auth`) y escucha cambios.
2. `RestaurantProvider` llama a la RPC `my_context` (perfil + membresías) y resuelve el restaurante
   activo (preferencia guardada por usuario). Aplica idioma y tema del perfil.
3. `ProtectedApp` decide: sin sesión → bienvenida; sin membresías → canjear invitación (o crear
   restaurante si es operador de plataforma); con membresía → `AppShell`.
4. Al cerrar sesión se vacía la caché de TanStack Query y las preferencias por usuario
   (dispositivos compartidos). En fase 8 también la base IndexedDB del usuario.

### Datos y caché
- TanStack Query con claves por restaurante (`['members', restaurantId]`), `staleTime` 30 s,
  sin reintentos en errores de permiso, sin polling. Invalidación explícita tras cada mutación.
- Sin Realtime todavía; se añadirá solo donde aporte valor (p. ej. lista de necesidades en vivo).

### PWA
- `vite-plugin-pwa` (Workbox `generateSW`), `registerType: 'prompt'`: la nueva versión espera a
  que el usuario pulse "Actualizar" (no se pierden formularios a medias). Comprobación de
  actualización cada hora mientras la app está abierta.
- Precache del "app shell" (JS/CSS/HTML/iconos/fuente latina). Las respuestas de la API **no** se
  cachean en el Service Worker: el modo offline de datos irá en IndexedDB por usuario/restaurante
  para poder borrarse al cerrar sesión.
- Manifest con iconos normales y maskable, `apple-touch-icon`, `viewport-fit=cover` y safe areas.

### Rendimiento
- Todas las pantallas con `React.lazy`. Chunks de vendor estables. JS inicial ≈ 210 KB gzip.
- Presupuesto: JS inicial ≤ 260 KB gzip; cada pantalla ≤ 15 KB gzip; LCP < 2,5 s en 4G de gama media.

## Backend
Ver `docs/DATABASE.md` y `docs/SECURITY.md`.

## Pruebas
Ver `docs/TESTING.md`.
