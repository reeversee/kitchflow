import { describe, expect, it } from 'vitest'
import { isChunkLoadError } from './chunks'

describe('isChunkLoadError', () => {
  it('recognises the message of each browser engine', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x/assets/Run-abc.js', // Chromium
      'Importing a module script failed.', // Safari
      'error loading dynamically imported module: https://x/assets/Run-abc.js', // Firefox
    ])
      expect(isChunkLoadError(new TypeError(message))).toBe(true)
  })

  it('leaves other errors alone', () => {
    expect(isChunkLoadError(new Error('not_found'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })
})
