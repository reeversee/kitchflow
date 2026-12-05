# Guía de uso

Guía breve para el equipo. Se ampliará con cada módulo.

## Instalar la app en el móvil
- **iPhone/iPad**: abre el enlace en **Safari** → botón Compartir → *Añadir a pantalla de inicio*.
  (Con iOS 16.4 o posterior también funciona desde Chrome o Edge, en su botón Compartir.)
- **Android**: abre el enlace en **Chrome** → menú ⋮ → *Instalar aplicación*. Samsung Internet:
  menú ≡ → *Añadir página a* → *Pantalla de inicio*.
- **Ordenador**: Chrome o Edge → icono de instalar en la barra de direcciones. Mac con Safari:
  *Archivo → Añadir al Dock*.
- Si abriste el enlace desde **WhatsApp o Instagram**, primero ábrelo en Safari o Chrome (menú ⋯
  → *Abrir en el navegador*): dentro de esas apps no se puede instalar.
- En **Perfil → Instalar la app** tienes los pasos para tu navegador.
- Instalada es mejor: se abre a pantalla completa y el teléfono conserva los datos sin conexión.
- Necesitas iOS 16.4 o posterior, o Chrome/Edge/Firefox actualizados. Si el navegador es demasiado
  antiguo, la app te lo dice al abrirla.

## Actualizaciones
- Cuando hay una versión nueva aparece **«Hay una nueva versión disponible»**. Pulsa *Actualizar*
  cuando te venga bien (nunca se actualiza sola en mitad del servicio). *Más tarde* lo vuelve a
  recordar en unas horas.
- Si estabas guardando algo, espera a que termine: el botón se activa solo.
- Los cambios pendientes de enviar no se pierden al actualizar.
- En **Perfil → Acerca de la app** ves tu versión y puedes *Buscar actualizaciones*.

## Entrar por primera vez (empleado)
1. Tu administrador te da un **código de invitación** (o un enlace que ya lo incluye).
2. Abre la app → *Tengo un código de invitación* → escribe el código → *Comprobar código*.
3. Verás el nombre del restaurante y tu rol. Escribe tu nombre, correo y una contraseña de al
   menos 10 caracteres (una frase corta es lo más fácil de recordar). Elige idioma.
4. *Crear cuenta y entrar*. Listo.

## He olvidado la contraseña
Pide a tu administrador (o jefe de cocina, si eres cocinero) un **código de recuperación**. En la
pantalla de inicio de sesión: *¿Has olvidado la contraseña?* → correo + código + nueva contraseña.
El código caduca a los 30 minutos.

## Cambiar idioma o apariencia
*Perfil* (tu inicial arriba a la derecha en el móvil) → Idioma (Español / Italiano) y Apariencia
(Automática / Clara / Oscura). Solo cambia para ti.

## Varios restaurantes
Si trabajas en más de uno, cambia de restaurante tocando su nombre en la parte superior. Para
unirte a otro: *Perfil → Unirme a otro restaurante* → código.

## Administradores
- **Invitar**: *Equipo → Invitar → Nueva invitación* → rol, usos y caducidad → *Generar código* →
  Copiar o Compartir (WhatsApp). El código solo se muestra una vez.
- **Cambiar rol / dar de baja / código de recuperación**: en *Equipo*, en la fila de cada persona.
- **Configuración**: nombre, zona horaria, idioma por defecto y módulos activos.
- **Copias y datos** (*Más → Copias y datos*):
  - *Descargar copia completa* (solo admin): un archivo `.json` con todo el restaurante. Guárdalo
    fuera del móvil; contiene nombres del equipo.
  - *Descargar hojas de cálculo* (solo admin): un `.zip` con un CSV por módulo para Excel.
  - *Historial*: cuánto historial incluir en las dos descargas (3 meses, 1 año —por defecto— o
    todo). Productos, recetas, proveedores, equipo y configuración van siempre completos; solo se
    recortan los registros por fecha (movimientos, temperaturas, mermas, tareas, auditoría…).
    Con años de uso, *Todo* puede ser un archivo grande.
  - *Comprobar una copia*: elige un `.json` y la app dice si está completo y sin cambios.
  - *Importar* (admin y jefe de cocina): productos o proveedores desde un CSV. Descarga la
    plantilla, rellénala, guárdala como «CSV UTF-8» y elígela: verás qué se añadirá y qué filas
    tienen errores antes de importar. Si hay errores no se importa nada; los nombres que ya
    existen no se modifican.
- **Copia de seguridad de toda la base de datos**: automática cada lunes; una vez al mes
  descárgala y compruébala (`docs/BACKUP.md`).

## Inventario
- **Marcar stock (modo rápido)**: en *Inventario*, toca la píldora de un producto para pasar de
  *Suficiente* → *Queda poco* → *Agotado*. Si te equivocas, pulsa *Deshacer* en el aviso.
- **Cantidades exactas**: toca la cantidad (p. ej. "2 kg") → elige *Recuento*, *Entrada*, *Salida*
  o *Merma* → escribe la cantidad (puedes usar coma) → *Guardar*. Verás cuánto quedará antes de
  guardar. Si intentas sacar más de lo que hay, la app te pedirá hacer un recuento.
- **Revisión rápida**: botón *Revisión rápida* arriba. Elige la zona (cámara, nevera…) y toca el
  estado de cada producto con un solo toque. La barra muestra cuántos llevas.
- **Buscar y filtrar**: busca sin preocuparte por acentos; filtra por *Agotados*, *Queda poco*,
  *Sin revisar*, favoritos, categoría o ubicación. En *Inicio* verás qué falta.
- **Ficha de producto**: toca el nombre para ver stock por ubicación, historial y la estrella de
  favorito.
- **Jefe de cocina y admin**: *+* para crear productos (modo rápido o exacto, unidad, mínimo y
  objetivo, formato de compra). *Categorías y ubicaciones* al final de la lista para editarlas.

## Pedidos y lista de compra
KitchFlow **no compra nada**: organiza qué hay que pedir y registra lo que hacéis.

- **La lista se hace sola**: cuando un producto pasa a *Queda poco* o *Agotado* aparece en
  *Pedidos → Lista de compra*, agrupado por su proveedor. Si alguien lo vuelve a marcar como
  *Suficiente* antes de revisarlo, desaparece. Si ya está pedido y pendiente de llegar, no se repite.
- **Cualquiera puede proponer**: botón *Añadir* en Pedidos, o *Añadir a la lista de compra* en la
  ficha de un producto (con nota y "urgente" opcionales).
- **Jefe de cocina / admin**:
  1. Toca un producto de la lista para ajustar cantidad, unidad (kg o cajas…), proveedor o nota.
  2. *Preparar pedido* en el grupo del proveedor → revisa el mensaje → *Abrir WhatsApp* (o Copiar /
     Compartir / abrir la app del proveedor) y envíalo.
  3. **Después** pulsa *Marcar como pedido realizado*. Abrir WhatsApp no cuenta como enviado.
  4. Cuando llegue la mercancía: *Pedidos → pestaña Pedidos → el pedido → Registrar recepción*.
     Viene relleno con lo pendiente; corrige lo que falte y *Guardar*. El inventario se actualiza
     solo (las cajas se convierten a kg según el formato de compra del producto).
  5. Si falta algo que no va a llegar: *Cerrar pedido*. Si no llegó nada: *Cancelar pedido* (los
     productos vuelven a la lista).
- **Proveedores** (*Más → Proveedores*): llamar, WhatsApp o correo con un toque. Para que el botón
  de WhatsApp funcione, guarda el número con prefijo (+34…). El proveedor principal de cada producto
  se elige al editar el producto.

## Tareas del día (Tareas en el móvil)
- **Checklists** (apertura, cierre, cambio de turno…): ábrela y marca cada paso. Los de número (p. ej.
  temperatura, admite negativos) se guardan con ✓; si algo es *Incorrecto*, la app pide explicar qué
  ha pasado. Cuando todo lo obligatorio está hecho queda *Completada* con quién y a qué hora.
- **Limpieza**: igual, con las limpiezas que tocan hoy por zona y cuándo se hizo cada una por última vez.
- **Mise en place**: elaboraciones de hoy o mañana por zona. Toca una para apuntar cuánto llevas,
  *Empezar*, *Marcar hecho* o *Bloquear* (con motivo, p. ej. "falta nata").
- **Jefe de cocina / admin**: *Plantillas* para crear checklists y limpiezas (qué pasos, qué días,
  hora límite, responsable). Editar una plantilla no cambia lo ya registrado. En mise en place,
  *Nueva elaboración* para hoy, o eligiendo días para que se repita sola. Las zonas se editan en
  *Inventario → Categorías, ubicaciones y zonas*.
- Las tareas de cada día aparecen al abrir la app ese día (hora de Canarias).

## Temperaturas (APPCC)
- En *Tareas → Temperaturas* cada equipo (cámara, congelador, mesa fría…) muestra sus controles de
  hoy (*pendiente*, *con retraso*, *no hecho*, *hecho*) y la última lectura.
- Toca **Anotar**, escribe la temperatura (botón **±** para valores bajo cero) y guarda. Si está
  fuera de rango, la app pide **qué has hecho** (acción correctora); el jefe la revisa después.
- ¿Te equivocaste? En la ficha del equipo, **Corregir**: se guarda una lectura nueva con el motivo y
  la original queda tachada como *Corregida* (nunca se borra).
- **Jefe de cocina / admin**: crear equipos con sus límites (la app no impone valores: ponlos según
  vuestro plan APPCC) y horas de control; revisar desviaciones; **Exportar** un mes en CSV.
- La app ayuda a registrar; no sustituye el plan APPCC ni la asesoría sanitaria.

## Incidencias
- Desde Inicio, **Comunicar incidencia**: qué pasa, tipo (avería, falta de producto, limpieza…) y
  prioridad. Todos pueden comentar.
- **Jefe de cocina / admin**: asignar responsable y prioridad, pasar a revisión/en curso, resolver
  (explicando cómo) y cerrar. Quien tiene asignada una incidencia puede ponerla en curso o resuelta.

## Caducidades
- En *Tareas → Caducidades*, **Revisar** muestra lo caducado, lo que caduca hoy y en los próximos
  2 días; *Todo* lista los lotes por orden de uso (FEFO) y marca **Usar primero**.
- **Nuevo lote**: elige el producto (o escribe el nombre de la elaboración), el tipo de fecha y la
  fecha **tal como viene en la etiqueta**. *Caducidad*: no se usa después. *Consumo preferente*:
  después puede perder calidad. La app nunca se inventa fechas.
- En la ficha del lote: **Abrir envase** (puedes poner una fecha más corta), **Corregir fecha** con
  motivo, **Gastado** o **Retirar** con motivo. Si el producto lleva stock exacto, al retirar puedes
  **descontarlo del inventario como merma** en el mismo paso.
- **Jefe de cocina / admin**: alargar fechas, cambiar el tipo de fecha y reactivar un lote cerrado.

## Alérgenos
- En *Más → Alérgenos* cada producto muestra lo que **contiene**, las **trazas** y cuántos grupos
  faltan por verificar. Filtra por alérgeno para ver qué productos lo contienen.
- Lo que nadie ha contestado aparece como **Sin verificar**: no significa "sin alérgeno".
- **Jefe de cocina / admin**: *Verificar* un producto contestando los 14 grupos según la etiqueta o
  la ficha del proveedor; queda guardado quién y cuándo.
- La información depende de lo que se registre; ante la duda, consulta la etiqueta original.

## Mermas
- En *Más → Mermas*, **Registrar**: elige el producto (o escribe la elaboración), la cantidad, el
  motivo y la fecha. Si el producto lleva stock exacto, se descuenta del inventario en el mismo paso
  (puedes desactivarlo). También desde la ficha del producto: **Registrar merma**.
- Arriba ves cuánto se ha tirado hoy, en 7 o en 30 días, por motivo y por producto. Toca un motivo
  para ver solo sus registros. Las cantidades solo se suman si son compatibles (kg con g, l con ml).
- ¿Te equivocaste? Abre el registro y **Anular** (el mismo día), explicando por qué; puedes devolver
  la cantidad al inventario. No se borra: queda tachado y deja de contar.
- **Jefe de cocina / admin**: anular cualquier registro y editar los **motivos** (icono de ajustes).

## Recetario
- En *Más → Recetario* busca por nombre o categoría, o filtra por **Favoritas** (la estrella de
  cada receta) y **Bases** (elaboraciones que se usan dentro de otras recetas).
- En la ficha, cambia las **Raciones** con − / + o escribiendo el número: todas las cantidades se
  recalculan (10 → 25 raciones multiplica por 2,5). **Volver a la base** deja la receta original.
- **Modo cocina**: letra grande, toca cada ingrediente y cada paso para marcarlo y la pantalla no
  se apaga mientras está abierto. **Compartir** envía la receta como texto; **Imprimir** la saca en
  papel sin menús.
- Los **alérgenos** muestran la revisión del jefe; si nadie ha revisado esa versión, ves lo que
  indican los ingredientes como sugerencia, y lo no verificado sigue *sin verificar*.
- **Jefe de cocina / admin**: **Nueva** receta, **Editar** (cada guardado es una versión nueva; las
  anteriores se ven en *Versiones*), **Archivar** y **Revisar alérgenos** grupo por grupo con la
  sugerencia de los ingredientes como guía. Si cambian los ingredientes, la receta pide revisar de
  nuevo.

## Horarios
- En *Más → Horarios*, **Mi horario** muestra tu semana (o el mes con *Mes*) con tus turnos, libres,
  vacaciones y ausencias, la partida y el total de horas planificadas. «(+1)» indica que sales al
  día siguiente; un turno partido muestra sus dos tramos.
- **Equipo** (si el restaurante lo permite) muestra quién trabaja cada día de la semana publicada.
- Cuando se publica tu semana o cambia un día, verás **Novedades en tu horario** en Inicio y en
  Horarios; pulsa **Entendido** cuando lo hayas visto.
- **Jefe de cocina / admin**: en *Equipo* elige el día y toca a una persona para asignar turno (o
  un *turno tipo*), libre, vacaciones o ausencia; *Aplicar también a* repite lo mismo en otros días.
  **Copiar semana anterior** rellena una semana vacía y **Publicar semana** la hace visible y avisa
  a cada persona. El resumen avisa si alguien tiene menos de 12 h de descanso entre turnos.
  El icono de ajustes abre los **turnos tipo** y qué ven los cocineros (todo el equipo o solo lo suyo).
- Es una planificación interna del equipo: no es un registro legal de jornada ni sirve para nóminas.

## Estadísticas (jefe de cocina / admin)
- En *Más → Estadísticas* elige **Hoy**, **Semana**, **Mes** o **Fechas** (hasta un año). Verás
  stock, tareas, temperaturas, mermas, caducidades, pedidos, incidencias y la actividad registrada.
- **Filtros** por categoría, zona o proveedor; se aplican a las secciones donde tienen sentido.
- Lo marcado como *Situación actual* (agotados, caducados aún sin retirar…) no depende del periodo.
  Toca una fila con flecha para ir a resolverlo.
- **Exportar**: CSV (se abre en Excel), JSON o **Imprimir** (también sirve para guardar en PDF).
- Son solo datos registrados en la app, sin estimaciones: si algo no se registra, no aparece.

## Notificaciones
- La **campana** (arriba; en ordenador, en el menú lateral) muestra cuántos avisos tienes sin leer.
  Tócala para ver la lista por días: *Hoy*, *Ayer*, *Anteriores*. Lo nuevo lleva la etiqueta **Nueva**.
- Toca un aviso para ir directamente a lo que hay que hacer (se marca como leído). **Marcar todas
  como leídas** limpia la lista de golpe.
- Avisos posibles: productos agotados y stock bajo, pendiente de pedir y pedidos con retraso,
  caducidad próxima y caducados sin retirar, tareas vencidas, tus elaboraciones de hoy, tareas
  asignadas, temperaturas fuera de rango, incidencias y cambios de horario. Los cocineros solo
  reciben los que les afectan.
- Los avisos de situación llegan como máximo **uno por tipo y día** y desaparecen solos si el
  problema se resuelve antes de leerlos. Si una temperatura vuelve a salir de rango, el aviso
  vuelve a aparecer con el número de veces.
- En **Preferencias** puedes apagar cada tipo de aviso.
- Los avisos se ven dentro de la app al abrirla; por ahora no llegan al móvil con la app cerrada.

## Sin conexión
Si se pierde la conexión aparece un aviso arriba y ves los últimos datos guardados en este
dispositivo (lo que ya habías abierto con conexión en los últimos días).

**Puedes seguir trabajando** en lo más habitual del servicio:
- cambiar el estado de un producto (Suficiente / Queda poco / Agotado),
- marcar pasos de checklists y limpiezas,
- avanzar elaboraciones de mise en place,
- registrar temperaturas (se guarda la hora en que la tomaste),
- registrar mermas.

Esos cambios se guardan en el teléfono con la marca **Pendiente de enviar** y se envían solos al
volver la conexión. Mientras tanto el resto del equipo todavía no los ve. Arriba verás cuántos
cambios esperan; toca **Ver** para revisarlos.

Si otra persona cambió lo mismo mientras estabas sin conexión, la app no lo pisa: lo marca como
**Conflicto** y tú decides si **aplicas tu cambio** o lo **descartas**. Si el servidor no acepta un
cambio (por ejemplo, la lista era de otro día) verás el motivo y podrás reintentar o descartarlo.

Sin conexión no se pueden hacer recuentos exactos de stock, corregir temperaturas ni crear o
editar fichas: la app te lo dirá. Si cierras sesión con cambios sin enviar, te avisará antes,
porque se perderían.
