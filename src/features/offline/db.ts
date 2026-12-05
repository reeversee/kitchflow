import { Dexie, type Table } from 'dexie'
import type { DehydratedState } from '@tanstack/react-query'
import type { OutboxOp } from './logic'

export interface CacheRow {
  id: 'queries'
  savedAt: number
  /** App version that wrote it: a new version never reads an older shape. */
  buster: string
  state: DehydratedState
}

const PREFIX = 'kitchflow-u-'

/**
 * One IndexedDB database per user: what was last loaded (read cache) and the changes waiting
 * to be sent (outbox). Nothing here is shared between people using the same device.
 */
export class UserDb extends Dexie {
  cache!: Table<CacheRow, string>
  outbox!: Table<OutboxOp, string>

  constructor(userId: string) {
    super(PREFIX + userId)
    this.version(1).stores({ cache: 'id', outbox: 'id, entity, userId, restaurantId, createdAt' })
  }
}

const open = new Map<string, UserDb>()

/** The user's local database, or null when the browser has no usable IndexedDB. */
export async function userDb(userId: string): Promise<UserDb | null> {
  const known = open.get(userId)
  if (known) return known
  if (typeof indexedDB === 'undefined') return null
  const db = new UserDb(userId)
  try {
    await db.open()
  } catch {
    return null
  }
  open.set(userId, db)
  return db
}

/** Deletes everything stored for this user on this device (explicit sign-out). */
export async function deleteUserDb(userId: string): Promise<void> {
  open.get(userId)?.close()
  open.delete(userId)
  try {
    await Dexie.delete(PREFIX + userId)
  } catch {
    /* ignore: nothing stored */
  }
}

/**
 * Removes every user's read cache on this device (session ended without an explicit sign-out,
 * e.g. the access was revoked). Queued changes stay so they can be sent when that person signs
 * in again; they are only ever sent with that person's own session.
 */
export async function clearAllReadCaches(): Promise<void> {
  try {
    const names = await Dexie.getDatabaseNames()
    await Promise.all(
      names
        .filter((n) => n.startsWith(PREFIX))
        .map(async (n) => {
          const known = open.get(n.slice(PREFIX.length))
          const db = known ?? new UserDb(n.slice(PREFIX.length))
          try {
            await db.cache.clear()
          } finally {
            if (!known) db.close()
          }
        }),
    )
  } catch {
    /* ignore */
  }
}
