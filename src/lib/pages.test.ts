import { describe, expect, it } from 'vitest'
import { PAGE_SIZE, fetchAll } from './pages'

describe('fetchAll', () => {
  it('keeps reading past the API row cap and stops on a short page', async () => {
    const total = PAGE_SIZE * 2 + 5
    const calls: [number, number][] = []
    const rows = await fetchAll((from, to) => {
      calls.push([from, to])
      const data = Array.from(
        { length: Math.max(0, Math.min(to, total - 1) - from + 1) },
        (_, i) => from + i,
      )
      return Promise.resolve({ data, error: null })
    })
    expect(rows).toHaveLength(total)
    expect(rows.at(-1)).toBe(total - 1)
    expect(calls).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, PAGE_SIZE * 2 - 1],
      [PAGE_SIZE * 2, PAGE_SIZE * 3 - 1],
    ])
  })

  it('fails instead of returning a partial list', async () => {
    let n = 0
    const read = fetchAll(() =>
      Promise.resolve(
        n++ === 0
          ? { data: Array.from({ length: PAGE_SIZE }, (_, i) => i), error: null }
          : { data: null, error: new Error('boom') },
      ),
    )
    await expect(read).rejects.toThrow('boom')
  })
})
