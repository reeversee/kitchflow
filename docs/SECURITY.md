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
| Dispositivo compartido | Ver datos del usuario anterior | Cierre de sesión vacía la caché en memoria, las preferencias y la base local de esa persona (IndexedDB `kitchflow-u-<id>`); si la sesión termina sin cerrar sesión (acceso revocado) se borran las copias de lectura de todos |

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
  el proyecto de Supabase: el build fija el origen exacto de `VITE_SUPABASE_URL` y en Cloudflare
  falla si no es https; sin `wss:` porque no se usa Realtime), `frame-ancestors 'none'`, HSTS,
  nosniff, Referrer-Policy, Permissions-Policy.

## Copias, exportación e importación (fase 9a)
- **Copia completa de la base de datos**: tarea semanal en un repositorio **privado** aparte; el
  volcado se cifra con *age* para la clave pública del propietario antes de salir del trabajo; la
  clave privada nunca está en GitHub ni en el código. La tarea no ejecuta código del repositorio
  público (solo paquetes de Ubuntu/PostgreSQL y una acción oficial fijada por commit) y tiene
  `permissions: {}`. La contraseña de la base de datos vive solo en el secreto `SUPABASE_DB_URL`
  y, durante la copia, en un archivo de contraseñas libpq (`PGPASSFILE`, permisos 600, borrado al
  terminar): nunca en los argumentos de un proceso.
- **Copia verificable**: un único `pg_dump` (una instantánea) y un manifiesto con tablas, filas,
  migraciones y huellas; `npm run backup:check` exige que la restauración coincida con él.
- **Exportación del restaurante** (`export_restaurant`): solo admin, limitada (10/h), auditada,
  sin secretos ni correos. El archivo lleva una huella SHA-256 de todo su contenido (datos,
  restaurante, fechas) para detectar cambios o daños.
- **Importación** (`import_catalog`): solo admin/jefe, validación en servidor (la del cliente
  solo normaliza), todo o nada, sin sobrescribir, idempotente, limitada (500 filas, 60/h), y
  atada a la vista previa (huella de las decisiones; si cambian, `preview_stale`). El
  archivo se lee en el dispositivo (máx. 1 MB); las celdas no se ejecutan ni se interpretan como
  fórmulas, y al exportar se neutralizan.

## Sin conexión (fase 8b)
- **Una base local por persona** (`kitchflow-u-<userId>`): copia de lectura de las consultas y
  cola de cambios. Nada se comparte entre personas del mismo dispositivo. La copia caduca a los
  7 días y no la lee una versión nueva de la app.
- **Cerrar sesión** borra la base de esa persona (avisando antes si hay cambios sin enviar). Si la
  sesión termina sola (p. ej. baja o reseteo), se borran las copias de lectura de todos y la cola
  queda para cuando esa misma persona vuelva a entrar.
- **La cola solo se envía con la sesión viva de su dueño** (`getSession()` debe devolver el mismo
  usuario); al abrir sin conexión con el token caducado, la sesión guardada solo sirve para saber
  quién usa el dispositivo y mostrar su copia: no da acceso a nada en el servidor.
- **El servidor decide**: los cambios llegan por las mismas RPC que online (permisos, restaurante
  del recurso, día cerrado, lista cancelada…) y son idempotentes por id de operación; llevan la
  referencia de lo que vio la persona (versión de stock; `revision` del paso o de la elaboración,
  que solo sube por trigger y nunca vuelve atrás aunque el estado sí) y el servidor responde
  `stale_version`/conflicto si otro lo cambió: nunca se pisa en silencio. Pasos y elaboraciones
  guardan un recibo por operación (`private.operation_receipts`, sin acceso de clientes, 30 días):
  un reintento tras una respuesta perdida no hace nada aunque alguien lo haya cambiado después, y
  un id reutilizado con otro contenido o por otra persona se rechaza (`operation_conflict`).
- **Cada envío lleva el token de su dueño** (cabecera `Authorization` fijada con `asUser`), no la
  sesión que tenga el cliente en ese instante: un cambio de cuenta a mitad de cola no puede
  enviar cambios de una persona como otra.
- **Caducidad**: la app no envía cambios de más de 21 días (solo se pueden descartar); los recibos
  del servidor duran 60, así que un reintento nunca llega cuando el servidor ya lo olvidó.
- **Cerrar sesión** borra primero la caché y la base local (máximo 3 s) y después la sesión; no
  depende de la red.
- **Lecturas de temperatura tardías**: se guarda la hora de la medición del dispositivo (máximo
  24 h atrás, nunca futura; 5 min de margen de reloj) y `created_at` sigue siendo la hora del
  servidor, así que un registro tardío siempre se distingue en auditoría.

## Auditoría de seguridad (fase 9b, 2026-12-05)
Repaso completo de la base de datos, las Edge Functions, el cliente, las dependencias y las
cabeceras publicadas. Lo que debe cumplirse en **todas** las tablas y funciones está ahora en
`supabase/tests/audit.test.ts`, de modo que una migración futura que lo olvide falla en las
pruebas (las excepciones están listadas con su motivo):
- RLS en todas las tablas, también en `private` (la migración 0014 lo activa en las 4 tablas
  internas que no lo tenían; ningún cliente tiene permisos sobre ellas, era una segunda barrera).
- Políticas solo para `authenticated`; el visitante anónimo no tiene tablas, columnas,
  secuencias, funciones ni esquema `private` (0014 le quita `private.shift_minutes` y, a los
  dos roles de cliente, la secuencia de `audit_logs`).
- Escritura directa de filas solo en favoritos y en enlaces proveedor–producto; las columnas que
  un cliente puede escribir son una **lista revisada** (218, ninguna de rol, estado, cantidades,
  autoría o historial); ningún cliente puede cambiar `id`, `restaurant_id`, `created_by`,
  `created_at` ni `user_id`.
- Toda referencia a datos de un restaurante que escribe el cliente lleva `restaurant_id` en la
  clave (no se puede apuntar a otro restaurante); las 5 referencias a personas están revisadas y
  protegidas por trigger o política.
- Todas las funciones fijan `search_path` (las SECURITY DEFINER, vacío); las que puede llamar un
  cliente son una **lista revisada** (55 RPC + 6 ayudantes de políticas), cada una con pruebas de
  comportamiento por rol y entre restaurantes; las `svc_*` son solo para las Edge Functions; no hay SQL
  dinámico; las vistas usan `security_invoker`; nada se publica en Realtime.
- Las reglas se comprobaron con defectos inyectados (permiso de columna a anónimos, columna
  escribible no revisada, clave ajena mal emparejada, `EXECUTE … INTO`, función sin
  `search_path`, política mixta, función de CHECK sin permiso): todos se detectan.
- Edge Functions: sin cambios necesarios (validación, límites, CORS y errores correctos).
- Dependencias: `npm audit` sin vulnerabilidades. Ningún secreto en el código publicado ni en
  el repositorio (la cadena `sb_secret_` del bundle es la comprobación de la propia librería).
- Cabeceras en producción comprobadas; recursos con caché inmutable e `index.html` sin caché.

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
5. **Hora de medición declarada por el dispositivo** (lecturas sin conexión): alguien podría
   anotar una lectura con hasta 24 h de retraso como si fuera de su hora. Mitigación: `created_at`
   del servidor queda junto a `measured_at` (la diferencia es visible) y no se aceptan horas
   futuras ni de más de un día.

6. **IP para los límites de las Edge Functions**: se usa `cf-connecting-ip` (la pone la red de
   Supabase y no la controla el cliente) y solo si falta, `x-forwarded-for`, que sí podría
   falsearse para repartir intentos entre «IPs». Aun así adivinar un código es inviable: los de
   reseteo tienen 8 caracteres de 32 símbolos (40 bits), caducan en 30 min y exigen el correo; los
   de invitación, 10 caracteres (50 bits).

## Lista de comprobación para cada cambio
- [ ] ¿Tabla nueva? RLS activado, revocar privilegios por defecto, políticas explícitas, pruebas por rol y entre restaurantes.
- [ ] ¿FK a otra tabla de tenant? Validar en la RPC que ambos pertenecen al mismo `restaurant_id`.
- [ ] ¿SECURITY DEFINER? `search_path = ''`, nombres cualificados, `auth.uid()`, grants explícitos.
- [ ] ¿Entrada de usuario? Validación en servidor (CHECK/RPC), no solo Zod en el cliente.
- [ ] ¿Exportación CSV? Neutralizar fórmulas (`=`, `+`, `-`, `@`, tab, CR).
- [ ] ¿Dependencia nueva? Mantenida, sin vulnerabilidades conocidas, justificada.
- [ ] `npm run check` y, si toca seguridad, revisión de Codex.

`npm audit` no sustituye una auditoría: es una señal más.
