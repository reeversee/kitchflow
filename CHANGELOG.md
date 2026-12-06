# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado semántico.

## [0.17.0] — 2026-12-06
### Cambiado
- **Nuevo diseño «Soft Flow»**: nueva identidad (logotipo, iconos de la app, pantalla de carga) y
  eslogan «Tu cocina, en armonía.»; rosa más sereno, tarjetas sin bordes, un color por módulo para
  orientarse de un vistazo; modo claro y oscuro de la misma calidad, sin parpadeo al abrir.
- **Inicio**: progreso del día, acciones rápidas y orden según el rol.
- **Inventario**: iconos por categoría y buscador más claro.
- **Checklists**: casillas grandes; los pasos hechos se agrupan abajo.
- **Sin conexión**: aviso más suave arriba de la pantalla.

### Corregido
- El progreso del día ya no cuenta como hechos los controles de temperatura que aún no tocan.

### Añadido (desarrollo)
- Página interna `/dev/design` (solo `npm run dev`) y guías de marca, pantallas y licencias.

## [0.16.0] — 2026-12-05
### Cambiado
- **Más fácil de tocar en el móvil**: todos los botones, filtros, selectores, interruptores y
  enlaces miden al menos 44 × 44 px.
- **Mejor lectura en modo oscuro**: textos secundarios, enlaces y la acción de los avisos con
  más contraste; la opción elegida en los selectores segmentados se distingue mejor.
- **Lectores de pantalla**: el calendario de horarios anuncia la fecha y el turno de cada día; la
  campana, el perfil y el estado de sincronización tienen nombres claros; el logotipo ya no se lee
  dos veces.
- **Equipo**: los nombres y correos ya no se cortan en el móvil; los controles bajan de línea.

### Añadido (desarrollo)
- `npm run test:a11y`: comprobación WCAG 2.2 AA y de 44 px en 67 pantallas, en claro y oscuro,
  móvil y escritorio, también en CI (junto al presupuesto de bundle).

## [0.15.0] — 2026-12-05
### Añadido
- **Copias y datos → Historial**: elige cuánto historial llevan la copia y las hojas de cálculo
  (3 meses, 1 año o todo). Con años de uso, la copia de todo podía pasar de 40 MB. La comprobación
  de una copia dice desde cuándo incluye historial.

### Cambiado
- La app carga antes: el italiano se descarga solo si lo usas y la parte del ZIP solo al abrir
  *Copias y datos*.
- Seguridad: la app solo puede conectarse a su propio proyecto de Supabase; las tablas internas
  tienen una protección más; reglas de seguridad de toda la base de datos comprobadas en cada
  cambio.
- Base de datos: un índice duplicado menos y uno nuevo para cerrar necesidades al recibir pedidos.

## [0.14.0] — 2026-12-05
### Añadido
- **Más → Copias y datos**:
  - *Copia completa del restaurante* (admin): todo el restaurante en un archivo con huella para
    detectar cambios; queda registrada.
  - *Hojas de cálculo* (admin): un ZIP con un CSV por módulo (inventario, movimientos,
    proveedores, pedidos, recetas, checklists, elaboraciones, temperaturas, incidencias, lotes,
    mermas y horarios) con nombres y horas del restaurante.
  - *Comprobar una copia* en el propio dispositivo.
  - *Importar productos y proveedores* desde Excel/CSV (admin y jefe de cocina) con plantilla en
    español e italiano, vista previa validada por el servidor, errores fila a fila, todo o nada.
- **Copia semanal automática y cifrada** de toda la base de datos (repositorio privado aparte) y
  `npm run backup:check` para comprobar en el ordenador que una copia se puede restaurar.

## [0.13.0] — 2026-12-05
### Añadido
- **Instalación paso a paso para tu navegador**: Safari y Chrome en iPhone, Chrome, Samsung y
  Firefox en Android, Safari en Mac, Chrome/Edge en ordenador. Si abres el enlace dentro de
  WhatsApp o Instagram, te dice que lo abras en Safari o Chrome. Confirma cuando queda instalada.
- **Perfil → Acerca de la app**: versión, fecha de publicación, *Buscar actualizaciones* y estado
  de los datos del dispositivo, con *Proteger* para que el navegador no los borre.
- Aviso claro si el navegador es demasiado antiguo (iOS anterior a 16.4, Chrome/Edge < 111,
  Firefox < 128) en lugar de una pantalla rota.
- Pruebas automáticas en el motor real de Safari (WebKit) y en Firefox.

### Cambiado
- Las actualizaciones se buscan también al volver a la app; *Más tarde* vuelve a avisar a las 4 h
  y nunca se actualiza mientras se está guardando algo.
- Al actualizar, cada ventana abierta espera a terminar sus guardados antes de recargarse.
- Si se publica una versión con la app abierta y una pantalla no puede abrirse, lo explica y deja
  reintentar; sin conexión, una pantalla que no estaba guardada lo dice claramente.
- Reabrir la app instalada vuelve a la ventana que ya estaba abierta, sin perder lo que había en
  pantalla.

## [0.12.0] — 2026-12-05
### Añadido
- **Trabajar sin conexión**: la app guarda en el teléfono una copia de lo que ya habías abierto
  (inventario, tareas, checklists, mise en place, recetas, temperaturas, mermas, caducidades,
  alérgenos y horarios) y la muestra al abrirla sin conexión.
- Sin conexión puedes **cambiar el estado de un producto, marcar pasos de checklists y limpiezas,
  avanzar elaboraciones, registrar temperaturas** (con la hora en que se tomaron) **y mermas**.
  Se guardan en el dispositivo con la marca **Pendiente de enviar** y se envían solos al volver la
  conexión, en orden y con reintentos.
- Barra «N cambios pendientes de enviar» y página **Cambios en este dispositivo** para revisarlos:
  **Conflicto** si otra persona cambió lo mismo mientras tanto (aplicar mi cambio o descartar) y
  **No enviado** con el motivo si el servidor no lo acepta (reintentar o descartar).
- En Temperaturas y Mermas se indica cuántos registros esperan en el dispositivo.
- Cerrar sesión con cambios sin enviar avisa antes.

### Seguridad e integridad
- Nunca «gana el último»: cada cambio guardado sin conexión lleva lo que vio la persona (versión
  o revisión) y el servidor lo rechaza como conflicto si alguien lo cambió después, también si lo
  dejó «como estaba». Reenviar un cambio ya aplicado no hace nada (recibo por operación).
- Un cambio cuya respuesta se perdió se reenvía con el mismo id y nunca se da por no enviado; no se
  puede descartar mientras se está enviando.
- Las lecturas de temperatura anotadas más tarde lo indican también en la lista de Temperaturas.
- Los cambios se envían por las mismas funciones del servidor, que vuelven a comprobar permisos,
  restaurante, día y estado al llegar; solo con la sesión de la misma persona.
- Lecturas de temperatura tardías: se guarda la hora de la medición (hasta 24 h antes, nunca
  futura) y la hora real de llegada; el historial y el CSV APPCC muestran «anotada más tarde».
- Datos del dispositivo separados por persona; se borran al cerrar sesión y caducan a los 7 días.

## [0.11.0] — 2026-12-05
### Añadido
- **Centro de notificaciones**: campana con el número de avisos sin leer (arriba en el móvil, en
  el menú lateral en ordenador) y lista por días (*Hoy*, *Ayer*, *Anteriores*) con la etiqueta
  **Nueva**; tocar un aviso lleva a lo que hay que hacer y lo marca como leído; **Marcar todas
  como leídas**.
- Avisos: productos agotados y stock bajo, pendiente de pedir, pedidos con retraso, caducidad
  próxima y caducados sin retirar, tareas vencidas, mis elaboraciones de hoy, tareas asignadas,
  temperaturas fuera de rango, incidencias (nueva, asignada, resuelta) y cambios de horario.
- **Preferencias** por persona y restaurante para apagar cada tipo; cada rol solo ve los suyos.
- Sin duplicados y con control de frecuencia: un aviso de situación por tipo y día (se retira
  solo si el problema se resuelve antes de leerlo); una temperatura repetida vuelve a avisar y
  cuenta las veces; nunca se avisa a alguien de su propia acción.

### Seguridad e integridad
- Cada persona solo lee sus propios avisos y solo mientras le correspondan (rol y módulos
  actuales); nadie puede escribirlos directamente; los enlaces solo llevan a rutas de la app.
- Los avisos se ven dentro de la app; por ahora no se envían al móvil con la app cerrada (Web Push
  se valorará más adelante, sin prometer entregas que no se pueden garantizar).

### Rendimiento
- El stock por producto se calcula sin sumar antes los saldos de todos los restaurantes.

## [0.10.0] — 2026-12-04
### Añadido
- **Estadísticas** para jefes de cocina y admin (*Más → Estadísticas*): hoy, esta semana, este mes
  o fechas a elegir (hasta un año), con filtros por categoría, zona y proveedor guardados en la
  dirección (se pueden recargar o compartir).
- Secciones: stock (agotados, queda poco, sin revisar), checklists y limpiezas completadas y sin
  completar, puntos con fallo, elaboraciones hechas/atrasadas, temperaturas (lecturas, fuera de
  rango, sin acción correctora, por revisar, por equipo y **días sin registros**), mermas por
  motivo y lo que más se tira, caducidades, pedidos (pendientes, en parte, con retraso, por
  proveedor), incidencias (abiertas, urgentes, tiempo mediano hasta resolver, por tipo y por
  equipo) y la actividad registrada en el periodo.
- Cada cifra con algo que resolver enlaza a su módulo; lo que es *situación actual* se indica.
- **Exportar** el informe a CSV (Excel), JSON o imprimir/PDF.
- Solo datos reales registrados en la app: sin estimaciones ni sumas de unidades incompatibles.

### Seguridad e integridad
- Una única función de lectura que se ejecuta con los permisos del usuario (RLS en cada tabla)
  y además exige jefe/admin; los cocineros ven la página de acceso restringido.
- El CSV neutraliza cualquier texto que pudiera ejecutarse como fórmula (guarda compartida con
  la exportación APPCC).

## [0.9.0] — 2026-12-04
### Añadido
- **Horarios del personal**: turnos, libres, vacaciones y ausencias por persona y día, con
  descanso, partida/puesto y nota; **turnos partidos** (dos tramos) y turnos que **pasan de
  medianoche** (p. ej. 22:00–06:00, marcado «+1»).
- **Mi horario** en vista semanal y mensual, con el total de horas planificadas calculado en tiempo
  real (zona del restaurante, Atlantic/Canary por defecto; los cambios de hora cuentan: una noche
  de 22:00 a 06:00 dura 7 h en marzo y 9 h en octubre).
- **Equipo**: los jefes planifican la semana día a día, aplican un turno a varios días de una vez,
  usan **turnos tipo**, **copian la semana anterior** y **publican**; resumen semanal por persona
  con aviso de menos de 12 h de descanso entre turnos (orientativo, también entre semanas).
- Las semanas sin publicar son borradores solo para jefes; al publicar o cambiar un día publicado,
  la persona afectada recibe un **aviso** en la app (Inicio y Horarios) hasta que lo marca como visto.
- Ajuste por restaurante: los cocineros ven el horario publicado de todo el equipo o solo el suyo.
- Inicio muestra **tu turno de hoy** y las novedades del horario.
- Aviso permanente: es planificación interna, no un registro legal de jornada ni sirve para nóminas.

### Seguridad e integridad
- Escrituras solo por RPC (jefes/admin) con control de versión por día: un cambio de otro jefe
  mientras editabas nunca se pisa (incluso si el día se vació y se volvió a rellenar); copiar
  semana con recibo por operación; horas en minutos exactos, validadas igual en servidor y app.

## [0.8.0] — 2026-12-04
### Añadido
- **Recetario**: fichas con nombre, categoría, descripción, raciones base, rendimiento, tiempos de
  preparación y cocción, ingredientes (producto del inventario, subreceta o texto libre) con
  cantidad, unidad y nota, pasos con minutos, equipamiento, conservación y observaciones.
- Búsqueda sin acentos, categorías, favoritas por persona y filtro de elaboraciones base.
- **Escalado** a cualquier número de raciones (p. ej. 10 → 25) con 3 decimales exactos, sin
  redondear nunca a cero, y paso automático g ↔ kg y ml ↔ l solo cuando la conversión es exacta.
- **Versiones**: cada guardado crea una versión nueva e inmutable (quién y cuándo); se pueden
  consultar las anteriores; si otra persona guardó mientras editabas, se avisa en vez de pisarla.
- **Subrecetas** sin ciclos: el servidor rechaza cualquier receta que acabe usándose a sí misma.
- **Alérgenos heredados** de productos y subrecetas como sugerencia; un jefe o admin los revisa por
  versión; lo no verificado nunca cuenta como "sin alérgeno" y se avisa si los ingredientes
  cambian después de la revisión.
- **Modo cocina**: pantalla completa con letra grande, ingredientes y pasos para ir marcando y la
  pantalla siempre encendida; compartir/copiar como texto e imprimir.

## [0.7.0] — 2026-12-04
### Añadido
- **Mermas**: registrar lo que se tira (producto del inventario en su unidad, o elaboración con
  cualquier unidad), motivo, fecha (hasta 30 días atrás), ubicación, lote opcional y observaciones
  (obligatorias con «Otros»); si el producto lleva stock exacto se descuenta en el mismo paso.
- Estadísticas por periodo (hoy, 7 y 30 días), por motivo y por producto, sin sumar unidades
  incompatibles; filtro por motivo.
- Anular una merma con motivo (quien la registró ese día, o jefes), con opción de devolver el stock;
  nunca se borra.
- Motivos configurables por restaurante (8 predeterminados) y retiradas de lote con merma incluidas
  en el registro.
- "Registrar merma" desde la ficha de producto.

## [0.6.0] — 2026-12-04
### Añadido
- **Caducidades (lotes, FEFO)**: registrar lotes de productos o elaboraciones con la fecha de la
  etiqueta, distinguiendo *caducidad* (no usar después) y *consumo preferente* (calidad); lista
  "Revisar" con caducados, hoy y próximos 2 días; aviso "Usar primero" por producto; abrir envase
  (solo se puede acortar la fecha), corregir fecha con motivo, gastado, retirar con motivo y, si el
  producto lleva stock exacto, descontarlo como merma en el mismo paso; historial por lote.
- **Alérgenos**: los 14 grupos de la UE por producto (contiene / puede contener / no contiene);
  lo no contestado queda *pendiente*, nunca "sin alérgeno"; solo jefes y admin verifican, con
  quién y cuándo; filtro por alérgeno.
- Caducidades en el resumen de tareas del día.

## [0.5.0] — 2026-12-04
### Añadido
- **Temperaturas (APPCC)**: equipos con límites propios y horas de control; controles del día
  (pendiente, con retraso, no hecho); registro rápido en el móvil con botón de signo para
  congeladores; fuera de rango exige acción correctora y la revisa el jefe; correcciones como
  registro nuevo con motivo (el original se conserva); historial por día; exportación CSV mensual.
- **Incidencias**: comunicar en pocos toques (tipo y prioridad), comentarios, responsable, flujo
  abierta → en revisión → en curso → resuelta → cerrada con historial; resumen en Inicio.
- Temperaturas en el resumen de tareas del día.

## [0.4.0] — 2026-12-04
### Añadido
- **Checklists y limpieza** con un único motor: plantillas con pasos (marcar, número, correcto/
  incorrecto con explicación, texto), frecuencia diaria/semanal/mensual/única, hora límite, zona y
  responsable; ejecuciones del día con quién y cuándo; historial que no cambia al editar plantillas.
- **Mise en place**: elaboraciones de hoy y mañana por zona, cantidad objetivo y hecha, bloqueo con
  motivo, elaboraciones recurrentes por días de la semana.
- Zonas configurables; resumen de tareas del día en Inicio y en la pestaña Tareas.

## [0.3.0] — 2026-12-04
### Añadido
- **Proveedores**: directorio con llamada, WhatsApp, correo, web y app del proveedor de un toque;
  días y horario de reparto; proveedor principal por producto.
- **Lista de compra automática**: una necesidad por producto, creada al marcar poco stock o agotado,
  retirada si vuelve a haber stock, sin duplicados y descontando lo ya pedido. Cualquiera puede
  proponer productos; el jefe de cocina revisa cantidades, unidades y proveedor.
- **Preparar pedido**: mensaje listo para WhatsApp/copiar/compartir, observaciones y fecha de
  entrega, confirmación explícita de "pedido realizado".
- **Pedidos y recepciones**: recepción total o parcial que actualiza el inventario (cajas → kg),
  cancelar o cerrar pedidos, historial.
- Resumen de lista de compra y pedidos por recibir en Inicio.
- App publicada en https://kitchflow.pages.dev con Supabase real.

## [0.2.0] — 2026-12-03
### Añadido
- **Inventario** (fase 3), diseñado para el teléfono: lista por categorías con búsqueda sin
  acentos, filtros (agotados, queda poco, sin revisar, favoritos, categoría, ubicación), cambio de
  estado con un toque y deshacer, cantidades exactas con hoja de movimiento (recuento, entrada,
  salida, merma, traslado) y vista previa del resultado, revisión rápida por zonas con progreso,
  ficha con stock por ubicación e historial paginado, alta/edición/archivado de productos,
  gestión de categorías, ubicaciones y unidades, favoritos por usuario.
- Dashboard con datos reales: agotados, queda poco y sin revisar, con enlace a la lista filtrada.
- Migración `20261203000002_inventory.sql`: FK compuestas por restaurante, estado derivado,
  movimientos inmutables e idempotentes, valores por defecto en español o italiano.
- Desactivar un módulo en Configuración lo oculta también por URL.

## [0.1.0] — 2026-12-03
### Añadido
- Base del proyecto: React 19, Vite 8, TypeScript 7 estricto, Tailwind 4, React Router 8,
  TanStack Query 5, React Hook Form + Zod 4, i18next (español e italiano).
- Sistema de diseño KitchFlow (tokens claro/oscuro AA, componentes accesibles), logotipo e iconos PWA.
- PWA instalable con actualización controlada, aviso sin conexión e instrucciones por plataforma.
- Multirrestaurante: perfiles, restaurantes, membresías con roles (admin, jefe de cocina, cocinero),
  invitaciones con código de un solo uso, alta solo por invitación, recuperación de contraseña con
  código emitido en la app, auditoría, RLS y RPC seguras.
- Pantallas de autenticación, configuración inicial, dashboard, equipo, invitaciones,
  configuración del restaurante y perfil.
- Pruebas: unitarias, seguridad de base de datos sobre PGlite, E2E con Playwright. CI en GitHub Actions.
- Documentación: producto, arquitectura, base de datos, permisos, seguridad, privacidad, diseño,
  pruebas, despliegue, copias, costes, decisiones, hoja de ruta, mantenimiento y guía de uso.
### Seguridad
- Correcciones de la revisión independiente de Codex (8 hallazgos; 7 corregidos, 1 aceptado con
  mitigación). Ver `docs/PROJECT_STATUS.md`.
