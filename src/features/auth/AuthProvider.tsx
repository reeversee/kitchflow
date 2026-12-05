import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { queryClient } from '@/app/queryClient'
import { clearAllReadCaches, deleteUserDb } from '@/features/offline/db'
import { env } from '@/lib/env'
import { supabase } from '@/lib/supabase'

interface AuthState {
  session: Session | null
  loading: boolean
  /** Signs out and deletes everything this person stored on the device (incl. unsent changes). */
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)
const STORAGE_KEY = 'kitchflow.auth'

/** Clears every per-user cache so a shared kitchen device never shows the previous user's data. */
export function clearUserCaches(): void {
  queryClient.clear()
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('kitchflow.active.')) localStorage.removeItem(key)
    }
  } catch {
    /* ignore */
  }
}

/**
 * Opening the app without connection after the access token expired: Supabase cannot refresh it,
 * so it reports no session although the person never signed out. The stored session is then used
 * ONLY to know who is using the device (to show their local copy and keep their queued changes);
 * nothing is sent until Supabase refreshes the session itself once the connection is back.
 */
function storedSessionWhileOffline(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as Partial<Session>) : null
    return parsed?.user?.id && parsed.refresh_token ? (parsed as Session) : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(env.isConfigured)

  useEffect(() => {
    if (!env.isConfigured) return
    let mounted = true
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return
      const offline = !data.session && error && isAuthRetryableFetchError(error)
      setSession(data.session ?? (offline ? storedSessionWhileOffline() : null))
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') {
        clearUserCaches()
        void clearAllReadCaches()
        setSession(null)
        return
      }
      // The initial check without connection is handled above (it may keep the stored session).
      if (event === 'INITIAL_SESSION' && !next) return
      setSession(next)
    })
    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      session,
      loading,
      signOut: async () => {
        const userId = session?.user.id
        // The device is cleaned first: nothing here waits on the network.
        clearUserCaches()
        if (userId)
          await Promise.race([
            deleteUserDb(userId).catch(() => {}),
            new Promise((resolve) => window.setTimeout(resolve, 3_000)),
          ])
        // Removes the local session at once; the server-side revoke may take longer.
        await supabase.auth.signOut({ scope: 'local' })
        setSession(null)
      },
    }),
    [session, loading],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
