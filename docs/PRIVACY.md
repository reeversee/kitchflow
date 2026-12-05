# Privacidad (RGPD) — borrador para revisión

> Documento técnico de apoyo. **No es asesoramiento legal** y KitchFlow no garantiza por sí sola
> el cumplimiento del RGPD. El restaurante debe revisarlo antes del uso real.

## Roles
- **Responsable del tratamiento**: el restaurante (decide para qué se usan los datos de su equipo).
- **Encargados**: Supabase (base de datos y autenticación) y Cloudflare (alojamiento web).
  Revisar y aceptar sus DPA (acuerdos de encargo) desde sus paneles. Región de datos: UE.

## Datos personales tratados
| Dato | Finalidad | Base | Dónde |
|---|---|---|---|
| Correo electrónico | Identificar la cuenta e iniciar sesión | Ejecución de la relación laboral / interés legítimo | `auth.users` (Supabase Auth) |
| Contraseña (hash bcrypt) | Autenticación | Idem | Supabase Auth (nunca la ve KitchFlow) |
| Nombre visible | Que el equipo sepa quién hizo qué | Idem | `profiles` |
| Preferencias (idioma, tema) | Personalizar la app | Idem | `profiles` |
| Rol y restaurante | Control de acceso | Idem | `restaurant_memberships` |
| Acciones registradas (auditoría, registros operativos) | Trazabilidad, seguridad alimentaria | Obligación legal (APPCC) / interés legítimo | tablas operativas, `audit_logs` |
| HMAC de la IP (no la IP) | Limitar abusos en alta/reseteo | Interés legítimo (seguridad) | `private.rate_limit_events`, se borra a las 24 h |

| Copia local de datos del restaurante y cambios sin enviar | Trabajar sin conexión | Interés legítimo (operativa) | IndexedDB del dispositivo, por persona; se borra al cerrar sesión y caduca a los 7 días |

**No se recogen**: DNI, dirección, datos bancarios, datos médicos, geolocalización, seguimiento.

## Derechos y procedimientos
- **Acceso / portabilidad**: el empleado ve sus datos en *Perfil*; exportación de datos autorizada
  por el admin (fase 9).
- **Rectificación**: el empleado edita su nombre; el correo lo cambia el operador.
- **Baja**: el admin da de baja la membresía (acceso revocado al instante). Los registros
  operativos se conservan (trazabilidad y APPCC) asociados al nombre visible.
- **Supresión de la cuenta**: el operador puede borrar el usuario en Supabase Auth; los registros
  históricos conservan la referencia (con `on delete set null` donde aplica) — valorar
  seudonimización (sustituir nombre por "Ex-empleado N") antes de borrar.
- **Conservación**: definir con el restaurante (p. ej. registros APPCC según su plan; auditoría
  2 años). No hay borrado automático de información operativa.

## Pendiente antes del uso real
- [ ] Texto informativo breve para empleados (qué datos, para qué, quién los ve).
- [ ] Aceptar DPA de Supabase y Cloudflare.
- [ ] Definir plazos de conservación con el restaurante.
