/*
 * Runs before the app (classic script, ES5 on purpose): if this browser is too old for
 * KitchFlow, show a clear message instead of a blank or broken screen. Supported: iOS/iPadOS
 * 16.4+, Chrome/Edge 111+, Firefox 128+, Samsung Internet 22+ (see docs/COMPATIBILITY.md).
 */
;(function () {
  var ok = false
  try {
    ok =
      typeof Array.prototype.toSorted === 'function' &&
      typeof Array.prototype.findLast === 'function' &&
      typeof structuredClone === 'function' &&
      !!window.crypto &&
      typeof window.crypto.randomUUID === 'function' &&
      !!window.CSS &&
      CSS.supports('color', 'color-mix(in srgb, red, blue)') &&
      CSS.supports('selector(:has(a))')
  } catch (err) {
    ok = !err && false
  }
  if (ok) return
  window.kitchflowUnsupported = true
  var it = /^it\b/i.test(navigator.language || '')
  var title = it ? 'Il tuo browser è troppo vecchio' : 'Tu navegador es demasiado antiguo'
  var body = it
    ? 'KitchFlow funziona con iPhone/iPad con iOS 16.4 o successivo, Chrome, Edge o Firefox aggiornati. Aggiorna il sistema o il browser e riapri questa pagina.'
    : 'KitchFlow funciona en iPhone/iPad con iOS 16.4 o posterior y en Chrome, Edge o Firefox actualizados. Actualiza el sistema o el navegador y vuelve a abrir esta página.'
  function show() {
    var boot = document.getElementById('boot')
    if (!boot) return
    // The app's own colours (light/dark tokens) without starting the app.
    var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    boot.removeAttribute('aria-hidden')
    boot.setAttribute('role', 'alert')
    boot.innerHTML = ''
    var box = document.createElement('div')
    box.style.cssText =
      'max-width:22rem;padding:1.5rem;text-align:center;font:16px/1.5 system-ui,-apple-system,sans-serif'
    var h = document.createElement('h1')
    h.style.cssText = 'font-size:1.25rem;margin:0 0 .5rem'
    h.textContent = title
    var p = document.createElement('p')
    p.style.margin = '0'
    p.textContent = body
    box.appendChild(h)
    box.appendChild(p)
    boot.appendChild(box)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show)
  else show()
})()
