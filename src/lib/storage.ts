/**
 * Persistent storage: asks the browser not to evict this app's data (offline copy and unsent
 * changes) when the device runs low on space. Browsers decide; nothing here is guaranteed.
 */
export type StorageProtection = 'protected' | 'evictable' | 'unknown'

const manager = (): StorageManager | undefined =>
  typeof navigator !== 'undefined' ? navigator.storage : undefined

export async function storageProtection(): Promise<StorageProtection> {
  const m = manager()
  if (!m?.persisted) return 'unknown'
  try {
    return (await m.persisted()) ? 'protected' : 'evictable'
  } catch {
    return 'unknown'
  }
}

/** Requests protection. Firefox asks the person, so only call it from a tap (or when installed). */
export async function protectStorage(): Promise<StorageProtection> {
  const m = manager()
  if (!m?.persist) return 'unknown'
  try {
    return (await m.persist()) ? 'protected' : 'evictable'
  } catch {
    return 'unknown'
  }
}

/** Installed apps get protection without a prompt on Chrome/Edge/Safari: ask once, silently. */
export function protectStorageWhenInstalled(standalone: boolean, ua: string): void {
  if (!standalone || /Firefox/.test(ua)) return
  void storageProtection().then((state) => {
    if (state === 'evictable') void protectStorage()
  })
}
