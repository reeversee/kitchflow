import { describe, expect, it } from 'vitest'
import es from '@/locales/es'
import { groupByDay, kindsFor, names, NOTIFICATION_KINDS, safeLink } from './logic'

describe('notification kinds', () => {
  it('leads get everything enabled; cooks never stock, purchasing or HACCP follow-up', () => {
    const all = [
      'inventory',
      'purchasing',
      'expiry',
      'checklists',
      'mise_en_place',
      'haccp',
      'incidents',
      'schedules',
    ] as const
    expect(kindsFor('head_chef', all)).toEqual([...NOTIFICATION_KINDS])
    expect(kindsFor('cook', all)).toEqual([
      'expiry_soon',
      'expired',
      'prep_pending',
      'task_assigned',
      'incident',
      'schedule',
    ])
    // Switched-off modules take their kinds with them.
    expect(kindsFor('admin', ['inventory', 'cleaning'])).toEqual([
      'stock_out',
      'stock_low',
      'task_overdue',
    ])
  })

  it('every kind has a name, a hint and a text in Spanish', () => {
    for (const kind of NOTIFICATION_KINDS) {
      expect(es.notifications.kinds[kind]).toBeTruthy()
      expect(es.notifications.hints[kind]).toBeTruthy()
    }
  })
})

describe('notification links and data', () => {
  it('follows only paths inside the app', () => {
    expect(safeLink('/incidents/abc')).toBe('/incidents/abc')
    expect(safeLink('/inventory?status=out')).toBe('/inventory?status=out')
    for (const bad of ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/a b', ''])
      expect(safeLink(bad)).toBe('/notifications')
  })

  it('reads names defensively', () => {
    expect(names({ names: ['Ternera', 3, null, 'Pollo'] })).toEqual(['Ternera', 'Pollo'])
    expect(names({ names: 'Ternera' })).toEqual([])
    expect(names({})).toEqual([])
  })
})

describe('grouping by day', () => {
  it('uses the restaurant’s clock, not UTC', () => {
    const now = new Date('2027-03-10T10:00:00Z')
    const items = [
      { id: 'a', updated_at: '2027-03-10T09:00:00Z' },
      // 23:30 on the 9th in Canarias (UTC+0) is "yesterday"; in Rome (UTC+1) it is already today.
      { id: 'b', updated_at: '2027-03-09T23:30:00Z' },
      { id: 'c', updated_at: '2027-03-01T12:00:00Z' },
    ]
    expect(
      groupByDay(items, 'Atlantic/Canary', now).map((g) => [g.group, g.items.map((i) => i.id)]),
    ).toEqual([
      ['today', ['a']],
      ['yesterday', ['b']],
      ['earlier', ['c']],
    ])
    expect(groupByDay(items, 'Europe/Rome', now).map((g) => [g.group, g.items.length])).toEqual([
      ['today', 2],
      ['earlier', 1],
    ])
  })
})
