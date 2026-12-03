# Seguridad

La seguridad es la prioridad nº 1. Este documento describe el modelo, los controles implementados,
los riesgos aceptados y cómo revisar cambios.

## Modelo de amenazas (resumen)
| Actor | Puede | Controles |
|---|---|---|
| Visitante anónimo | Llamar a la API pública con la clave `anon`, a las Edge Functions | Sin permisos sobre tablas ni RPC; Edge Functions con validación, rate limiting por IP (HMAC) y límite de 4 KB |
| Empleado de otro restaurante | Manipular IDs en peticiones | RLS por membresía; RPC re-verifican rol y pertenencia del restaurante del recurso (no del parámetro) |
| Cocinero | Intentar escalar privilegios | Sin UPDATE/INSERT directos sobre membresías/invitaciones; roles solo cambian vía RPC de admin |
| Jefe de cocina | Intentar actos administrativos o tomar cuentas | Sin permisos de admin; reseteo solo de cocineros **exclusivos de su restaurante** |
| Admin de un restaurante | Intentar afectar a otro restaurante o a cuentas compartidas | Reseteo bloqueado para cuentas con acceso a otros restaurantes u operadores (`reset_requires_operator`) |
| Empleado dado de baja | Seguir accediendo | Membresía `removed` ⇒ RLS deniega al instante; códigos de reseteo invalidados |
| Dispositivo compartido | Ver datos del usuario anterior | Cierre de sesión vacía caché de consultas y preferencias por usuario (fase 8: IndexedDB por usuario) |

## Controles implementados (fase 2)
- **RLS en todas las tablas** con políticas explícitas; las tablas sensibles no tienen ninguna
  política de escritura para clientes. Pruebas de acceso cruzado y por rol en `supabase/tests`.
- **Privilegios mínimos**: se revocan los privilegios por defecto que Supabase concede a `anon` y
  `authenticated` y se conceden solo los necesarios (incluido grant por columnas: `code_hash` de las
  invitaciones nunca es legible por la API).
- **SECURITY DEFINER** con `set search_path = ''`, nombres totalmente cualificados, `auth.uid()`
  como única fuente de identidad, `EXECUTE` revocado a `public`/`anon` y concedido explícitamente.
  Funciones de servicio (`svc_*`) ejecutables **solo** por `service_role`.
- **Invitaciones**: código aleatorio de 50 bits (alfabeto sin ambigüedades), solo se guarda el
  SHA-256, se muestra una vez, caducidad 1 h–30 días, usos 1–50, revocación, consumo atómico con
  bloqueo de fila (`FOR UPDATE`), una sola vez por usuario, registro en auditoría, el rol viene de
  la invitación (nunca del cliente). El enlace lleva el código en el fragmento `#` (no llega a logs
  del servidor).
- **Rate limiting**: fallos por cliente (HMAC de IP) y por usuario; comprobación y registro
  serializados con `pg_advisory_xact_lock` por (tipo, sujeto); los fallos se registran sin
  excepción para que no se deshagan. Intentos de alta medidos por cliente (10/h).
- **Reseteo de contraseña sin correo**: código de 40 bits, 30 min, 5 intentos y se quema; un único
  código vivo por persona (índice único parcial + bloqueo consultivo); autoridad comprobada al
  emitir **y al canjear** (rol actual del emisor, rol actual del objetivo, cuenta exclusiva del
  restaurante, no operador); invalidación al cambiar rol o dar de baja; canje en dos fases
  (reserva → cambio en Auth → confirmación o liberación).
- **Alta solo por invitación**: registro público desactivado en Supabase Auth; la Edge Function
  `join` crea la cuenta solo si la invitación es válida y la elimina si el canje falla.
- **Frontend**: React escapa el contenido; sin `dangerouslySetInnerHTML`; errores del servidor
  traducidos a mensajes propios (nunca se muestra texto crudo); `service_role` nunca en el cliente.
- **Cabeceras** (`public/_headers`): CSP estricta (`script-src 'self'`, `connect-src` solo
  Supabase), `frame-ancestors 'none'`, HSTS, nosniff, Referrer-Policy, Permissions-Policy.

## Revisión independiente
- 2026-12-03 · Codex (solo lectura) revisó migración, Edge Functions y cliente. 8 hallazgos:
  7 corregidos con pruebas de regresión (reseteo entre restaurantes, revalidación al canjear,
  códigos concurrentes, rate limit no atómico, reseteo que consumía el código ante fallo de Auth,
  sondeo de correos, límite de cuerpo eludible). Ver `docs/PROJECT_STATUS.md`.

## Riesgos aceptados (revisar periódicamente)
1. **Cuenta huérfana** si la Edge Function `join` crea el usuario y tanto el canje como el borrado
   compensatorio fallan. Impacto bajo: sin membresía, RLS no le da acceso a ningún dato. Se
   registra en logs y hay consulta de limpieza en `docs/MAINTENANCE.md`.
2. **Enumeración de correos con un código válido**: `email_exists` se muestra para que un
   empleado sepa que debe iniciar sesión; mitigado con límite de 10 intentos/h por cliente y la
   necesidad de un código vigente.
3. **Cambio de contraseña y sesiones abiertas**: tras un reseteo, las sesiones existentes pueden
   seguir válidas hasta que caduque su token (1 h) — limitación de la API admin sin JWT del usuario.
   Si se sospecha compromiso, dar de baja la membresía (efecto inmediato) y reactivar después.
4. **Rate limiting basado en IP** puede compartir límite entre empleados tras la misma IP del
   restaurante: límites holgados (20 fallos/15 min) para no bloquear uso legítimo.

## Lista de comprobación para cada cambio
- [ ] ¿Tabla nueva? RLS activado, revocar privilegios por defecto, políticas explícitas, pruebas por rol y entre restaurantes.
- [ ] ¿FK a otra tabla de tenant? Validar en la RPC que ambos pertenecen al mismo `restaurant_id`.
- [ ] ¿SECURITY DEFINER? `search_path = ''`, nombres cualificados, `auth.uid()`, grants explícitos.
- [ ] ¿Entrada de usuario? Validación en servidor (CHECK/RPC), no solo Zod en el cliente.
- [ ] ¿Exportación CSV? Neutralizar fórmulas (`=`, `+`, `-`, `@`, tab, CR).
- [ ] ¿Dependencia nueva? Mantenida, sin vulnerabilidades conocidas, justificada.
- [ ] `npm run check` y, si toca seguridad, revisión de Codex.

`npm audit` no sustituye una auditoría: es una señal más.
