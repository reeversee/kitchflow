import { describe, expect, it } from 'vitest'
import { csvDocument } from '@/lib/csv'
import type { Report } from './api'
import { percent, presetRange, reportRows, validRange, type ReportLabels } from './logic'

const id = (s: string) => s
const labels = (): ReportLabels => {
  const proxy = new Proxy({}, { get: (_, k) => String(k) }) as Record<string, string>
  return {
    ofTotal: (d: number, t: number) => `${d}/${t}`,
    hours: (v: number) => `${v} h`,
    withdrawalReason: id,
    incidentCategory: id,
    stock: proxy,
    tasks: proxy,
    haccp: proxy,
    waste: proxy,
    expiry: proxy,
    orders: proxy,
    incidents: proxy,
    activityTitle: 'activity',
    activity: { receipts: 'receipts' },
  } as unknown as ReportLabels
}

const empty: Report = {
  from: '2027-03-01',
  to: '2027-03-07',
  today: '2027-03-07',
  timezone: 'Atlantic/Canary',
  generated_at: '2027-03-07T10:00:00Z',
  stock: { total: 0, unknown: 0, out: [], low: [] },
  waste: { records: 0, voided: 0, by_reason: [], top_items: [] },
  checklists: {
    total: 0,
    completed: 0,
    missed: 0,
    cleaning_total: 0,
    cleaning_completed: 0,
    cleaning_missed: 0,
    open_today: 0,
    failed_items: 0,
  },
  prep: { total: 0, done: 0, in_progress: 0, blocked: 0, pending: 0, overdue: 0 },
  orders: {
    placed: 0,
    open: 0,
    partial: 0,
    received: 0,
    closed: 0,
    cancelled: 0,
    late: 0,
    by_supplier: [],
  },
  haccp: { readings: 0, out_of_range: 0, without_action: 0, pending_review: 0, equipment: [] },
  expiry: {
    registered: 0,
    consumed: 0,
    withdrawn: 0,
    withdrawn_by_reason: [],
    expired_now: 0,
    best_before_past_now: 0,
    expiring_soon_now: 0,
  },
  incidents: {
    created: 0,
    resolved: 0,
    open_now: 0,
    urgent_open_now: 0,
    median_hours_to_resolve: null,
    by_category: [],
    top_equipment: [],
  },
  activity: {
    stock_movements: 0,
    temperature_readings: 0,
    checklists_completed: 0,
    prep_done: 0,
    waste_records: 0,
    orders_placed: 0,
    receipts: 4,
    incidents_created: 0,
    lots_registered: 0,
  },
}

describe('report periods', () => {
  it('this week starts on Monday, this month on the 1st', () => {
    expect(presetRange('today', '2027-03-10')).toEqual({ from: '2027-03-10', to: '2027-03-10' })
    expect(presetRange('week', '2027-03-10')).toEqual({ from: '2027-03-08', to: '2027-03-10' })
    expect(presetRange('week', '2027-03-14')).toEqual({ from: '2027-03-08', to: '2027-03-14' })
    expect(presetRange('month', '2027-03-10')).toEqual({ from: '2027-03-01', to: '2027-03-10' })
  })

  it('accepts real ranges of up to a year, like the database', () => {
    expect(validRange('2027-03-01', '2027-03-01')).toBe(true)
    expect(validRange('2027-01-01', '2028-01-02')).toBe(true)
    expect(validRange('2027-01-01', '2028-01-03')).toBe(false)
    expect(validRange('2027-03-02', '2027-03-01')).toBe(false)
    expect(validRange('2027-02-30', '2027-03-01')).toBe(false)
    expect(validRange('', '2027-03-01')).toBe(false)
    expect(percent(1, 3)).toBe(33)
    expect(percent(0, 0)).toBeNull()
  })
})

describe('report export', () => {
  it('flattens every section and keeps user text formula-safe', () => {
    const report: Report = {
      ...empty,
      stock: { ...empty.stock, out: [{ id: 'p', name: '=HYPERLINK("x")', category: null }] },
      haccp: {
        ...empty.haccp,
        equipment: [{ name: 'Cámara', readings: 3, out_of_range: 1, days_without: null }],
      },
      incidents: { ...empty.incidents, median_hours_to_resolve: 6.5 },
    }
    const rows = reportRows(report, labels())
    expect(rows).toContainEqual(['title', 'out', 1])
    expect(rows).toContainEqual(['title', 'out', '=HYPERLINK("x")'])
    expect(rows).toContainEqual(['title', 'median', '6.5 h'])
    expect(rows).toContainEqual(['activity', 'receipts', 4])
    // Equipment without scheduled checks has no "days without readings" row.
    expect(rows.some((r) => r[1] === 'Cámara · daysWithout')).toBe(false)
    const csv = csvDocument(rows)
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain(`title;out;"'=HYPERLINK(""x"")"`)
  })
})
