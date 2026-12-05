# Compatibilidad

Última revisión: 2026-12-05 (fase 8c).

## Navegadores soportados
| Plataforma | Mínimo | Notas |
|---|---|---|
| iPhone / iPad (Safari) | iOS / iPadOS **16.4** | Instalar: Compartir → *Añadir a pantalla de inicio*. Instalada conserva los datos sin conexión (Safari sin instalar puede borrarlos tras 7 días sin abrirla). |
| iPhone / iPad (Chrome, Edge, Firefox) | iOS 16.4 | Usan el motor de Safari; desde iOS 16.4 también pueden *Añadir a pantalla de inicio* desde Compartir. |
| Android (Chrome / Edge) | Chrome **111** | Instalación nativa (*Instalar aplicación*). |
| Android (Samsung Internet) | **22** | Menú ≡ → *Añadir página a* → *Pantalla de inicio*. |
| Android (Firefox) | **128** | Menú ⋮ → *Instalar*. |
| Windows / macOS / Linux (Chrome, Edge) | **111** | Icono de instalar en la barra de direcciones. |
| macOS (Safari) | Safari 17 (Sonoma) para instalar | *Archivo → Añadir al Dock*. Para usarla sin instalar basta Safari 16.4. |
| Firefox de escritorio | **128** | Funciona, pero Firefox no instala apps web en el ordenador. |
| Navegadores dentro de otras apps (Instagram, Facebook, WhatsApp, TikTok…) | — | No permiten instalar: la app pide abrir el enlace en Safari o Chrome. |

Los mínimos vienen de Tailwind CSS 4 (`color-mix`, `@property`, capas en cascada) y de funciones
de JavaScript que usa la app (`Array.prototype.toSorted`, `structuredClone`,
`crypto.randomUUID`).

## Navegador demasiado antiguo
`public/compat.js` se ejecuta antes que la app (script clásico ES5, permitido por la CSP al ser del
mismo origen). Si faltan esas funciones, muestra en español o italiano qué versión hace falta, en
lugar de una pantalla en blanco o rota, y la app no arranca. Se prueba en e2e simulando un motor
antiguo.

## Qué se prueba y dónde
| Motor | Dónde | Qué |
|---|---|---|
| Chromium (Pixel 7, perfil iPhone 14, escritorio 1440 px) | Local y CI (`npm run test:e2e`) | Toda la batería e2e |
| **WebKit real** (motor de Safari, perfil iPhone 14) | Local y CI (`npm run test:compat`) | Acceso, inventario, tareas, APPCC, sin conexión y compatibilidad |
| **Firefox real** | Solo CI (trabajo `compat`) | Lo mismo que WebKit. En el PC del propietario Windows bloquea el ejecutable de Firefox de Playwright |

Límite de las pruebas: Playwright solo puede simular la API a través del Service Worker en
Chromium, así que en WebKit y Firefox se prueban sin Service Worker y se omiten las 2 pruebas que lo
necesitan (abrir sin conexión una app ya cargada y cerrar sesión con cambios pendientes).

**Un emulador no es un dispositivo**: antes de cada lanzamiento hay que pasar la lista manual de
`docs/TESTING.md` en un iPhone y un Android reales.

## Limitaciones conocidas de cada plataforma
- **iOS**: sin aviso de instalación nativo (hay que usar Compartir); sin Background Sync (los
  cambios sin conexión se envían con la app abierta); el almacenamiento de Safari sin instalar
  puede borrarse tras 7 días sin uso. Pantalla de carga: se usa la de la propia app (fondo y logo);
  no se generan las ~20 imágenes de arranque específicas de iOS.
- **Todas**: el navegador puede borrar los datos locales si falta espacio. La app pide protegerlos
  (Perfil → *Datos en este dispositivo*); instalada, Chrome/Edge/Safari suelen concederlo solos.
  Firefox pregunta a la persona, por eso allí solo se pide al pulsar *Proteger*.
