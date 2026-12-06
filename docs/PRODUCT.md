# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Elegido por el propietario en la especificación maestra (React + Vite + TypeScript + Tailwind,
Supabase, PWA, Cloudflare Pages). Detalle y desviaciones justificadas en `docs/DECISIONS.md`.

## Users

- **Cocineros**: usan el móvil con una mano, de pie, durante la preparación o el servicio, a menudo
  con las manos ocupadas o húmedas, poca paciencia para menús profundos y conexión irregular.
  Tareas: marcar stock, completar tareas, registrar temperaturas, mermas e incidencias, consultar
  recetas y su horario.
- **Jefe de cocina**: revisa necesidades de compra, prepara y comparte pedidos (WhatsApp o apps de
  proveedores), registra recepciones, organiza elaboraciones, tareas y horarios, supervisa APPCC.
- **Administrador**: configura el restaurante, gestiona equipo, invitaciones, módulos y datos.

Equipo inicial: 2–10 personas en un restaurante de Tenerife (zona horaria Atlantic/Canary).
Idiomas: español e italiano; cada persona elige el suyo.

## Product Purpose

Sustituir listas de papel, mensajes dispersos de WhatsApp y notas personales por un único sitio
fiable que responda en todo momento: **¿qué necesita atención en la cocina ahora mismo?**
Éxito = el equipo lo usa a diario sin formación larga, el jefe prepara pedidos en minutos y los
registros APPCC están completos y trazables.

## Positioning

Herramienta operativa de cocina, no un TPV ni un ERP: inventario rápido (estados de un toque o
cantidades exactas), necesidades de compra que distinguen lo pendiente de lo ya pedido y se
comparten como texto, y registros de seguridad alimentaria con trazabilidad. Coste operativo cero
y datos portables bajo control del restaurante.

## Operating Context

- Cocina profesional: luz intensa, ruido, interrupciones, dispositivos compartidos.
- Pedidos reales por WhatsApp o apps de proveedores: KitchFlow organiza y registra, **no compra**.
- APPCC: la app apoya el plan del restaurante; los límites los fija el plan real, no la app.
- Multirrestaurante preparado; creación de restaurantes controlada (solo operadores de plataforma).

## Capabilities and Constraints

- Fuera de alcance sin autorización: TPV, ERP financiero, facturación, reparto, marketplace,
  compra automática, nóminas, reservas, red social.
- Presupuesto 0 €/mes; sin servicios de pago ni dependencias comerciales obligatorias.
- Sin correo transaccional: alta por invitación; recuperación con código emitido en la app.
- Offline parcial: lecturas cacheadas y cola de escrituras para operaciones de cocina (fase 8).
- La app no garantiza por sí sola el cumplimiento legal (APPCC, RGPD, registro de jornada).

## Brand Commitments

- Nombre **KitchFlow**; dirección visual **Soft Flow**; eslogan «Tu cocina, en armonía.»
  (it: «La tua cucina, in armonia.»). Rediseño aprobado por el propietario el 2026-12-06.
- Rosa de marca #C83B79 (oscuro #E77EAC), calma, superficies suaves sin bordes, tinte por módulo;
  sin neón, degradados ni glassmorphism. Detalle en `docs/BRAND_GUIDELINES.md`.
- Logotipo: K de trazo redondeado con la pata inferior como curva de flujo; SVG como formato principal.
- Tipografía Inter local; iconos Lucide; categorías con Fluent Emoji plano (MIT).

## Evidence on Hand

No hay datos reales todavía. Los datos de demostración (`supabase/seed/demo.sql`, mocks de e2e)
son ficticios y nunca deben aparecer en producción. No inventar métricas ni testimonios.

## Product Principles

1. Lo accionable primero: cada pantalla responde qué hay que hacer ahora.
2. Un toque para lo frecuente (stock, tareas, temperaturas); confirmación solo para lo destructivo,
   deshacer para lo reversible.
3. Honestidad de estado: nunca mostrar como guardado en servidor lo que está solo en local, ni
   como terminado un módulo que no lo está.
4. Seguridad e integridad por encima de la comodidad.
5. Sostenible para años: coste cero, dependencias mínimas, datos exportables.

## Accessibility & Inclusion

WCAG 2.2 AA como mínimo: contraste verificado, objetivos táctiles ≥ 44 px, estados no
dependientes solo del color, navegación por teclado y lector de pantalla, textos ≥ 16 px en
campos (evita zoom en iOS), respeto de `prefers-reduced-motion`. Usuarios con poca experiencia
tecnológica: lenguaje claro, sin jerga.
