import { createClient } from 'npm:@supabase/supabase-js@2'

/** Service-role client. Lives only inside Edge Functions; never shipped to browsers. */
export function adminClient() {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('Supabase service credentials missing')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
