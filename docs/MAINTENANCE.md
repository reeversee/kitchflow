# Mantenimiento

Objetivo: que KitchFlow funcione durante años con el mínimo esfuerzo y sin depender de una IA.

## Tareas periódicas
| Frecuencia | Tarea |
|---|---|
| Semanal | Copia de seguridad (`docs/BACKUP.md`) |
| Mensual | `npm outdated` + `npm audit`; aplicar parches de seguridad; `npm run check` |
| Trimestral | Revisar cuotas y condiciones en `docs/COSTS.md` (actualizar fecha); probar una restauración en pruebas; revisar riesgos aceptados de `docs/SECURITY.md` |
| Anual | Actualizaciones mayores de dependencias (una a una, con pruebas) |

## Arrancar el proyecto en un ordenador nuevo
```bash
git clone URL_DEL_REPO
```
```bash
npm ci
```
```bash
npx playwright install chromium
```
Copiar `.env.example` → `.env.local` y rellenar. `npm run dev`.

## Actualizar dependencias con seguridad
1. Rama nueva. 2. `npm outdated`. 3. Actualizar **de una en una** las mayores, leyendo su
changelog. 4. `npm run check`, `npm run test:e2e` y, si cambia la interfaz, `npm run test:a11y`. 5. Probar en un móvil. 6. Merge.
Nunca actualizaciones automáticas sin supervisión en producción.

## Revisar errores
- Navegador: consola (los errores de ruta se registran ahí; el usuario ve un mensaje neutro).
- Supabase: *Logs* (retención 1 día en Free) → API, Auth, Edge Functions.
- Cloudflare: *Deployments* → registro del build.

## Gestión de empleados
- Alta: *Equipo → Invitar* → compartir código o enlace.
- Olvidó la contraseña: *Equipo* → icono de llave → darle el código en persona (30 min).
  Si trabaja en varios restaurantes o es operador, el reseteo lo hace el operador de plataforma:
  *Supabase → Authentication → Users → usuario → Reset password / Update user*.
- Baja: *Equipo* → icono de baja. El historial se conserva; se puede volver a invitar.
- Nuevo operador de plataforma: `insert into public.platform_admins (user_id) …` (SQL Editor).

## Limpieza de cuentas huérfanas (raro)
Cuentas creadas por `join` cuyo canje falló y no pudieron borrarse (ver logs de la función):
```sql
select u.id, u.email, u.created_at
from auth.users u
where not exists (select 1 from public.restaurant_memberships m where m.user_id = u.id)
  and not exists (select 1 from public.platform_admins p where p.user_id = u.id)
  and u.created_at < now() - interval '1 day';
```
Revisar la lista y borrar desde *Authentication → Users*.

## Problemas de instalación PWA
Navegadores y versiones mínimas: `docs/COMPATIBILITY.md`.
- **«Tu navegador es demasiado antiguo»**: actualizar iOS (16.4+) o el navegador. No hay forma de
  saltarlo: la app no funcionaría bien.
- **No aparece la opción de instalar**: casi siempre es un navegador dentro de otra app (WhatsApp,
  Instagram). Abrir el enlace en Safari/Chrome. Perfil → *Instalar la app* indica los pasos del
  navegador en uso.
- **iPhone**: Compartir → *Añadir a pantalla de inicio* (Safari; o Chrome/Edge con iOS 16.4+). Si
  el icono sale mal, borrar el acceso y volver a añadirlo.
- **Android**: Chrome → ⋮ → *Instalar aplicación*. Si no aparece, comprobar que la web carga por
  HTTPS y que no está ya instalada.
- **No se actualiza**: Perfil → *Acerca de la app* → *Buscar actualizaciones* → *Actualizar*. En
  último caso cerrar todas las ventanas de la app y abrirla de nuevo.
- **«No se pudo abrir esta pantalla»**: se publicó una versión mientras la app estaba abierta, o
  falla la conexión. *Reintentar* (o Perfil → *Buscar actualizaciones* → *Actualizar*).
- **«Esta pantalla no está guardada en el dispositivo»**: sin conexión y esa pantalla nunca se abrió
  en ese teléfono (o la app aún no estaba instalada del todo). Abrirla una vez con conexión.
- **Datos borrados sin conexión**: el navegador puede liberar espacio. Perfil → *Datos en este
  dispositivo* → *Proteger*; instalar la app ayuda.

## Recuperar el servicio tras una incidencia
1. ¿Proyecto Supabase pausado? Panel → reactivar (ocurre tras 7 días sin uso).
2. ¿Fallo tras despliegue? Cloudflare → rollback al despliegue anterior.
3. ¿Datos dañados? Restaurar la última copia en pruebas, verificar, luego en producción.
4. Documentar en `docs/PROJECT_STATUS.md` → *Problemas conocidos*.
