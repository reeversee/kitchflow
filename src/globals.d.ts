/** Build identifier injected by Vite (see vite.config.ts). */
declare const KITCHFLOW_BUILD_ID: string
/** package.json version, set at build time. */
declare const KITCHFLOW_VERSION: string

interface Window {
  /** Set by public/compat.js when the browser is too old to run the app. */
  kitchflowUnsupported?: boolean
}
