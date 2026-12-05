/** Public runtime configuration. Only VITE_* values reach the browser — never secrets. */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const env = {
  supabaseUrl: url?.trim() ?? '',
  supabaseAnonKey: anonKey?.trim() ?? '',
  isConfigured: Boolean(url?.trim() && anonKey?.trim()),
  appVersion: KITCHFLOW_VERSION,
} as const
