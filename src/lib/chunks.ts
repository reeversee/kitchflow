/**
 * A screen's code could not be loaded: after a deploy (old file names gone) or without
 * connection on a screen this device never opened. Messages differ by browser.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch dynamically|ChunkLoadError|Unable to preload CSS/i.test(
    message,
  )
}
