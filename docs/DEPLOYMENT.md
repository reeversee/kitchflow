# Despliegue

Entornos: **desarrollo** (tu ordenador) · **pruebas** (proyecto Supabase "kitchflow-test" + previews
de Cloudflare) · **producción** (proyecto Supabase "kitchflow-prod" + `*.pages.dev`). El plan Free de
Supabase permite 2 proyectos activos: exactamente estos dos.

> Nunca introduzcas una tarjeta, nunca actives un plan de pago ni una prueba gratuita que lo exija.

## 1. GitHub
Repositorio privado: `https://github.com/reeversee/kitchflow` (remoto `origin` ya configurado).

Si el push falla con *"refusing to allow a Personal Access Token to create or update workflow"*, el
token guardado en Windows no tiene el permiso `workflow`. Bórralo para que Git pida iniciar sesión de
nuevo en el navegador (el inicio de sesión por navegador incluye ese permiso):
```bash
printf "protocol=https\nhost=github.com\n\n" | git credential reject
```
```bash
git push -u origin main
```

## 2. Supabase (paso a paso, sin coste)
1. Entra en <https://supabase.com> → *Start your project* → regístrate con GitHub.
2. Crea una organización con plan **Free**.
3. *New project* → nombre `kitchflow-test`, región **West EU (Ireland)** o **Central EU (Frankfurt)**
   (datos en la UE por RGPD), genera una contraseña de base de datos fuerte y **guárdala en tu
   gestor de contraseñas** (no me la pegues en el chat).
4. Repite para `kitchflow-prod` más adelante (cuando el entorno de pruebas esté validado).
5. En cada proyecto:
   - *Authentication → Sign In / Providers → Email*: desactiva **Allow new users to sign up** y
     **Confirm email**; longitud mínima de contraseña **10**.
   - *Authentication → URL Configuration*: Site URL = la URL de Cloudflare (o `http://localhost:5173` en pruebas).
   - *Project Settings → API*: copia **Project URL** y la clave **anon / publishable** (pública).
     La clave `service_role` / secret **no** se copia a ningún sitio del frontend.

### Aplicar migraciones
**Antes**, lanza una copia a mano (`kitchflow-backups` → *Actions* → *Copia semanal* → *Run
workflow*) y espera el ✓ (ver `docs/BACKUP.md`).

Opción A (sin instalar nada): *SQL Editor* → pega el contenido de cada archivo de
`supabase/migrations/` en orden → *Run*.

Opción B (CLI vía npx, sin Docker):
```bash
npx supabase login
```
```bash
npx supabase link --project-ref TU_PROJECT_REF
```
```bash
npx supabase db push
```

### Edge Functions
```bash
npx supabase functions deploy join --no-verify-jwt --use-api
```
```bash
npx supabase functions deploy reset-password --no-verify-jwt --use-api
```
Secretos (en *Edge Functions → Secrets* o por CLI). `RATE_LIMIT_PEPPER` = cadena aleatoria larga:
```bash
npx supabase secrets set RATE_LIMIT_PEPPER=pon-aqui-40-caracteres-aleatorios ALLOWED_ORIGINS=https://kitchflow.pages.dev,http://localhost:5173
```
`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase automáticamente.

### Primer administrador (operador de plataforma)
1. *Authentication → Users → Add user → Create new user*: tu correo y contraseña, marca
   **Auto Confirm User**.
2. *SQL Editor*:
   ```sql
   insert into public.platform_admins (user_id)
   select id from auth.users where email = 'TU_CORREO';
   ```
3. Abre la app, inicia sesión → verás "Configura tu restaurante".

## 3. Cloudflare Pages
**En uso:** proyecto `kitchflow` → <https://kitchflow.pages.dev>, rama `main`, variables `VITE_SUPABASE_URL` y
`VITE_SUPABASE_ANON_KEY` del proyecto Supabase. Si cambia la dirección, actualizar también el secreto
`ALLOWED_ORIGINS` de las Edge Functions.

1. <https://dash.cloudflare.com> → regístrate (plan Free) → *Workers & Pages → Create → Pages →
   Connect to Git* → elige el repositorio `kitchflow`.
2. Configuración de build:
   - Framework preset: *None* · Build command: `npm run build` · Output: `dist`
   - Variables: `NODE_VERSION=24`, `VITE_SUPABASE_URL=…`, `VITE_SUPABASE_ANON_KEY=…`
     (las del proyecto correspondiente: previews → pruebas; producción → prod).
3. La app queda en `https://<nombre>.pages.dev` con HTTPS. Cabeceras de seguridad y caché en
   `public/_headers`. Sin `404.html`, Pages sirve la SPA para cualquier ruta (fallback SPA
   automático; comprobar en el primer despliegue que `/team` recarga bien).

## 4. Desarrollo local
```bash
cp .env.example .env.local
```
Rellena con los valores del proyecto de **pruebas** y `npm run dev`.

## Flujo de publicación
1. `npm run check` en local (o CI verde en GitHub).
2. Migraciones nuevas → aplicar en **pruebas** → probar → **copia de seguridad de prod**
   (`docs/BACKUP.md`) → aplicar en **prod**.
3. Subir la versión en `package.json` y `CHANGELOG.md` (se muestra en Perfil → *Acerca de*).
4. Merge a `main` → Cloudflare despliega. Las apps abiertas lo detectan en menos de una hora (o
   al volver a primer plano) y muestran "Hay una nueva versión"; nadie se actualiza sin pulsar.
5. CI: `check`, `e2e` (Chromium) y `compat` (WebKit + Firefox) deben quedar en verde.

## Rollback
- Frontend: Cloudflare → proyecto → *Deployments* → despliegue anterior → *Rollback*. Para las apps
  ya actualizadas, la versión anterior llega como una actualización más (aviso → *Actualizar*). Una
  pantalla abierta de la versión retirada que no encuentre su código muestra «No se pudo abrir
  esta pantalla» → *Reintentar*.
- Los cambios pendientes de enviar sobreviven a actualizaciones y rollbacks (están en IndexedDB y
  se envían por las mismas funciones del servidor). Si un rollback de base de datos cambia la firma
  de esas funciones, darán error visible en «Cambios en este dispositivo», nunca se aplican a
  medias.
- Base de datos: las migraciones son aditivas; para revertir, migración nueva que deshaga el
  cambio. Si hubo pérdida de datos: restaurar la última copia (`docs/BACKUP.md`) en pruebas,
  verificar y después en producción.
- Nunca ejecutar migraciones destructivas en producción sin copia verificada y autorización.
