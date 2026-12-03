import { describe, expect, it } from 'vitest'
import es from './es'
import it_ from './it'

type Tree = { [k: string]: string | Tree }

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out.set(key, v)
    else for (const [kk, vv] of leaves(v, key)) out.set(kk, vv)
  }
  return out
}

const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).toSorted()

describe('locales', () => {
  const esLeaves = leaves(es as unknown as Tree)
  const itLeaves = leaves(it_ as unknown as Tree)

  it('Italian has exactly the same keys as Spanish', () => {
    expect([...itLeaves.keys()].toSorted()).toEqual([...esLeaves.keys()].toSorted())
  })
  it('no empty translations', () => {
    const empty = [...esLeaves, ...itLeaves].filter(([, v]) => v.trim() === '').map(([k]) => k)
    expect(empty).toEqual([])
  })
  it('interpolation variables match in every string', () => {
    const mismatched = [...esLeaves]
      .filter(([k, v]) => vars(itLeaves.get(k) ?? '').join() !== vars(v).join())
      .map(([k]) => k)
    expect(mismatched).toEqual([])
  })
})
