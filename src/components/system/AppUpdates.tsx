import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { useRegisterSW } from 'virtual:pwa-register/react'

export type CheckResult = 'available' | 'current' | 'offline' | 'unsupported' | 'failed'

interface UpdateState {
  /** A new version is installed and waiting for the person to apply it. */
  available: boolean
  /** The prompt was postponed ("Más tarde"); the version stays available in Profile. */
  snoozed: boolean
  snooze: () => void
  /** A save is in flight: reloading now could cut it off, so applying waits. */
  busy: boolean
  apply: () => void
  check: () => Promise<CheckResult>
}

const UpdateContext = createContext<UpdateState | null>(null)

/** How often the app looks for a new version while open, and when it comes back to the front. */
const CHECK_EVERY = 60 * 60_000
const FOREGROUND_MIN_GAP = 15 * 60_000
const SNOOZE = 4 * 60 * 60_000

/** Waits until a version being downloaded is installed; null if it failed or took too long. */
function settled(worker: ServiceWorker): Promise<boolean | null> {
  return new Promise((resolve) => {
    const done = () => {
      if (worker.state === 'installed' || worker.state === 'activated') resolve(true)
      else if (worker.state === 'redundant') resolve(null)
    }
    worker.addEventListener('statechange', done)
    window.setTimeout(() => resolve(null), 30_000)
    done()
  })
}

/** Resolves once no save is in flight in this tab (checked twice to cover a write starting). */
function whenIdle(isMutating: () => number): Promise<void> {
  return new Promise((resolve) => {
    let quiet = 0
    const tick = () => {
      quiet = isMutating() === 0 ? quiet + 1 : 0
      if (quiet >= 2) resolve()
      else window.setTimeout(tick, 300)
    }
    tick()
  })
}

/**
 * Controlled updates: a new version downloads in the background and waits until the person
 * applies it, never in the middle of a save. They are reminded again after a while or on the
 * next start, and can always check and apply from Profile.
 */
export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const registration = useRef<ServiceWorkerRegistration | null>(null)
  const lastCheck = useRef(0)
  const [snoozedUntil, setSnoozedUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const mutating = useIsMutating()
  const queryClient = useQueryClient()
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      registration.current = reg ?? null
    },
    // The new version took control (from this tab or another one): every open tab reloads, but
    // only once its own saves have finished, so no change in flight is cut off.
    onNeedReload() {
      void whenIdle(() => queryClient.isMutating()).then(() => window.location.reload())
    },
  })

  const check = useCallback(async (): Promise<CheckResult> => {
    const reg = registration.current
    if (!reg) return 'unsupported'
    if (!navigator.onLine) return 'offline'
    lastCheck.current = Date.now()
    try {
      await reg.update()
    } catch {
      return navigator.onLine ? 'failed' : 'offline'
    }
    // First visit: the worker installing is this version itself, not an update.
    if (!reg.active) return 'current'
    if (reg.waiting) return 'available'
    if (reg.installing) return (await settled(reg.installing)) ? 'available' : 'failed'
    return 'current'
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => void check(), CHECK_EVERY)
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      setNow(Date.now())
      if (Date.now() - lastCheck.current > FOREGROUND_MIN_GAP) void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [check])

  // Bring the reminder back when the pause ends.
  useEffect(() => {
    if (snoozedUntil <= now) return
    const timer = window.setTimeout(() => setNow(Date.now()), snoozedUntil - now)
    return () => window.clearTimeout(timer)
  }, [snoozedUntil, now])

  const value = useMemo<UpdateState>(
    () => ({
      available: needRefresh,
      snoozed: snoozedUntil > now,
      snooze: () => {
        const at = Date.now()
        setNow(at)
        setSnoozedUntil(at + SNOOZE)
      },
      busy: mutating > 0,
      apply: () => {
        if (mutating > 0) return
        void updateServiceWorker(true)
      },
      check,
    }),
    [needRefresh, snoozedUntil, now, mutating, updateServiceWorker, check],
  )
  return <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
}

export function useAppUpdate(): UpdateState {
  const ctx = useContext(UpdateContext)
  if (!ctx) throw new Error('useAppUpdate must be used inside UpdateProvider')
  return ctx
}
