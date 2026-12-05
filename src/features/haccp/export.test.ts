import { describe, expect, it } from 'vitest'
import type { CorrectiveAction, Equipment, TemperatureRecord } from './api'
import { buildCsv, type CsvLabels, recordedLate } from './export'

const labels: CsvLabels = {
  recordedLate: 'Anotada más tarde',
  date: 'Fecha',
  time: 'Hora',
  equipment: 'Equipo',
  value: 'Temp',
  min: 'Min',
  max: 'Max',
  result: 'Resultado',
  recordedBy: 'Por',
  notes: 'Notas',
  state: 'Estado',
  correction: 'Corrección',
  action: 'Medida',
  reviewedBy: 'Revisado',
  reviewNote: 'Nota',
  superseded: 'Corregida',
  inForce: 'Vigente',
  inRange: 'Correcta',
  outOfRange: 'Fuera de rango',
}

const base = {
  equipment_id: 'e1',
  min_temp: 0,
  max_temp: 4,
  notes: null,
  recorded_by: 'u1',
  corrects_id: null,
  correction_reason: null,
}

const records: TemperatureRecord[] = [
  {
    ...base,
    id: 'a',
    root_id: 'a',
    value: 40,
    in_range: false,
    measured_at: '2026-12-04T09:05:00Z',
    created_at: '2026-12-04T09:05:00Z',
  },
  {
    ...base,
    id: 'b',
    root_id: 'a',
    corrects_id: 'a',
    correction_reason: 'Coma; olvidada',
    value: 4,
    in_range: true,
    measured_at: '2026-12-04T09:05:00Z',
    created_at: '2026-12-04T09:06:00Z',
  },
  // Another month: excluded.
  {
    ...base,
    id: 'c',
    root_id: 'c',
    value: 3,
    in_range: true,
    measured_at: '2026-11-30T23:30:00Z',
    created_at: '2026-11-30T23:30:00Z',
  },
]
const actions: CorrectiveAction[] = [
  {
    id: 'x',
    record_id: 'a',
    action: '=HYPERLINK("x")',
    created_by: 'u1',
    created_at: '',
    status: 'reviewed',
    reviewed_by: 'u2',
    reviewed_at: '',
    review_note: null,
  },
]
const equipment = [{ id: 'e1', name: 'Cámara 1' }] as Equipment[]

const csvLine = (notes: string) =>
  buildCsv({
    month: '2026-12',
    timeZone: 'Atlantic/Canary',
    lang: 'es',
    records: [{ ...records[2]!, measured_at: '2026-12-05T10:00:00Z', notes }],
    actions: [],
    equipment,
    names: new Map(),
    labels,
  })
    .csv.trim()
    .split('\r\n')[1]!

describe('buildCsv', () => {
  const { csv, rows } = buildCsv({
    month: '2026-12',
    timeZone: 'Atlantic/Canary',
    lang: 'es',
    records,
    actions,
    equipment,
    names: new Map([
      ['u1', 'Ana'],
      ['u2', 'Luis'],
    ]),
    labels,
  })
  const lines = csv.replace('﻿', '').trim().split('\r\n')

  it('keeps superseded readings and their corrections, only for the month', () => {
    expect(rows).toBe(2)
    expect(lines[1]).toContain(';40;0;4;Fuera de rango;Ana;;Corregida;;')
    expect(lines[2]).toContain(';4;0;4;Correcta;Ana;;Vigente;"Coma; olvidada";')
  })

  it('starts with a BOM and neutralises spreadsheet formulas', () => {
    expect(csv.startsWith('﻿')).toBe(true)
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")";Luis;`)
  })

  it('only exempts complete numbers from formula neutralising', () => {
    expect(csvLine('-1+2')).toContain(";'-1+2;")
    expect(csvLine('\t=cmd')).toContain(";'\t=cmd;")
    expect(csvLine('+34 600')).toContain(";'+34 600;")
    expect(csvLine('-18,5')).toContain(';-18,5;')
  })

  it('shows when a reading reached the server late (taken without connection)', () => {
    expect(
      recordedLate(
        { measured_at: '2026-12-04T09:05:00Z', created_at: '2026-12-04T09:06:00Z' },
        'Atlantic/Canary',
      ),
    ).toBe('')
    expect(
      recordedLate(
        { measured_at: '2026-12-04T09:05:00Z', created_at: '2026-12-04T11:40:00Z' },
        'Atlantic/Canary',
      ),
    ).toBe('2026-12-04 11:40')
    expect(lines[0]!.endsWith(';Anotada más tarde')).toBe(true)
  })

  it('uses local dates and times', () => {
    expect(lines[1]!.startsWith('2026-12-04;09:05;Cámara 1;')).toBe(true)
  })
})
