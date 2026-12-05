# Costes y cuotas gratuitas

**Objetivo: 0 €/mes.** No es una promesa de gratuidad perpetua: los proveedores pueden cambiar sus
condiciones. Este documento se revisa cada 3 meses (ver `docs/MAINTENANCE.md`).

**Última verificación: 2026-12-03** (lectura de las páginas oficiales enlazadas).

## Supabase — plan Free
Fuentes: <https://supabase.com/pricing> ·
<https://supabase.com/docs/guides/platform/billing-on-supabase> ·
<https://supabase.com/docs/guides/platform/backups> ·
<https://supabase.com/docs/guides/auth/auth-smtp> ·
<https://supabase.com/docs/guides/functions/limits>

| Recurso | Cuota Free | Uso previsto (2–10 usuarios) |
|---|---|---|
| Proyectos | 2 por organización (los pausados no cuentan) | 1 producción + 1 pruebas |
| Base de datos | 500 MB por proyecto | < 50 MB durante años (texto, sin imágenes) |
| Usuarios activos (MAU) | 50.000 | ≤ 10 |
| Egress | 5 GB (+5 GB cacheado) | Muy bajo (JSON paginado) |
| Storage | 1 GB, subida máx. 50 MB | No se usa todavía |
| Edge Functions | 500.000 invocaciones/mes; 150 s, 2 s CPU, 256 MB | Altas y reseteos: decenas al mes |
| Realtime | 200 conexiones concurrentes; 2 M mensajes/mes | Solo donde aporte valor (fase posterior) |
| Copias automáticas | **No incluidas** en Free | Copias propias (ver `docs/BACKUP.md`) |
| PITR | No disponible en Free | — |
| Logs | 1 día de retención | Suficiente para depurar al momento |

**Riesgos y mitigaciones**
- **Pausa por inactividad**: los proyectos Free se pausan tras **1 semana sin actividad**. El uso
  diario del restaurante lo evita. Si se pausa, se reactiva desde el panel de Supabase (pasos de
  restauración no verificados en documentación; comprobar en el panel cuando ocurra). No se
  implementan "pings" artificiales para eludir la política.
- **Sin backups automáticos**: mitigado con exportaciones propias y `pg_dump` (documentado).
- **SMTP integrado**: solo envía a miembros del equipo de Supabase, 2 mensajes/hora, sin SLA. Por
  eso KitchFlow no depende del correo (decisión del propietario).
- No hace falta tarjeta para crear el proyecto Free (no verificado en las páginas leídas: no
  introducir ninguna tarjeta en ningún caso).

## Cloudflare Pages — plan Free
Fuentes: <https://developers.cloudflare.com/pages/platform/limits/> (modificada 2026-11-28) ·
<https://www.cloudflare.com/plans/developer-platform/>

| Recurso | Cuota Free | Uso previsto |
|---|---|---|
| Builds | 500/mes, 1 concurrente, 20 min máx. | Pocos por semana |
| Archivos por sitio | 20.000, máx. 25 MiB cada uno | ~50 archivos |
| `_headers` | 100 reglas | 5 |
| Subdominio `*.pages.dev` + HTTPS | Incluido | Sí |
| Ancho de banda | Sin cifra publicada en la página de límites | Bajo |

Alternativa equivalente: **Workers Static Assets** (peticiones a assets estáticos gratuitas e
ilimitadas según la página de precios de Workers; modo SPA con `not_found_handling`). No se encontró
aviso de retirada de Pages.

## GitHub (repositorio de la app público + repositorio privado de copias)
Fuente: <https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions>

- GitHub Free incluye **12 USD/mes de cómputo** de Actions para repos privados ≈ 2.000 minutos en
  runner Linux de 2 núcleos (cálculo propio con 0,006 USD/min).
- CI de KitchFlow: ~3–5 min por push (Linux) más ~3–4 min del trabajo de compatibilidad
  (WebKit + Firefox, en paralelo) → ~8 min de cómputo por push; cientos de pushes al mes caben.
- **Sin método de pago, al agotarse la cuota simplemente se bloquea** (no se cobra). No añadir
  método de pago.
- Artefactos: 500 MB; el CI solo sube informes de fallo con retención de 3 días.
- El repositorio de la app es **público**: Actions no consume cuota allí.
- **Copias de seguridad** (`kitchflow-backups`, privado): ~3–5 min a la semana (≈ 20 min/mes de
  los ~2.000 gratis) y unas 13 copias cifradas de pocos MB (90 días) dentro de los 500 MB.

## Otros servicios: ninguno
Sin dominios propios, sin APIs comerciales, sin SMS, sin WhatsApp Business API, sin
monitorización de pago, sin IA en tiempo de ejecución. Fuentes Inter alojadas en el propio sitio
(licencia SIL OFL).

## Si una cuota se queda corta
1. Medir (panel de Supabase → Usage).
2. Optimizar (paginación, índices, menos peticiones).
3. Si sigue sin bastar: **consultar al propietario antes** de cualquier cambio con coste.
   Alternativas gratuitas documentadas: Postgres autoalojado (la base de datos es PostgreSQL
   estándar y las migraciones son SQL portable), Workers Static Assets, Netlify/Vercel Free.
