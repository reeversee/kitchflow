import { useRef } from 'react'

/**
 * Operation id for a form: reused while the content (key) is the same, so a retry after a lost
 * response is applied once, and renewed when the user edits it (the server rejects a reused id
 * with different content as operation_conflict).
 */
export function useOperationId() {
  const op = useRef<{ key: string; id: string } | null>(null)
  return (key: string) => {
    if (op.current?.key !== key) op.current = { key, id: crypto.randomUUID() }
    return op.current.id
  }
}
