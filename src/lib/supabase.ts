import { createClient } from '@supabase/supabase-js'
import { env } from './env'

/**
 * Single Supabase client for the app. Uses the public anon key: every row is protected by RLS
 * and every sensitive write goes through a SECURITY DEFINER RPC that re-checks the caller.
 */
export const supabase = createClient(
  env.supabaseUrl || 'http://localhost.invalid',
  env.supabaseAnonKey || 'not-configured',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'kitchflow.auth',
    },
    global: { headers: { 'x-client-info': `kitchflow-web/${env.appVersion}` } },
  },
)

/**
 * Sends a request with a specific person's access token instead of whatever session the client
 * holds at that moment (offline deliveries: a queued change must never go out as someone else).
 */
export function asUser<Q extends { setHeader(name: string, value: string): Q }>(
  query: Q,
  accessToken: string | undefined,
): Q {
  return accessToken ? query.setHeader('Authorization', `Bearer ${accessToken}`) : query
}

/** Calls an Edge Function anonymously (join / reset-password). */
export async function callEdge<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${env.supabaseUrl}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: env.supabaseAnonKey },
    body: JSON.stringify(body),
  })
  const data = (await res.json().catch(() => null)) as T | null
  if (data === null) throw new Error('server_error')
  return data
}
