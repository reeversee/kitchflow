// Applies the saved theme before the first paint (no light/dark flash). Mirrors src/lib/theme.ts.
;(function () {
  var pref = null
  try {
    pref = localStorage.getItem('kitchflow.theme')
  } catch {
    /* private mode: follow the system */
  }
  var dark =
    pref === 'dark' ||
    (pref !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#141416' : '#F5F5F7')
})()
