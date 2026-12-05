import { describe, expect, it } from 'vitest'
import { csvDocument } from './csv'
import { parseCsv } from './csvParse'

describe('parseCsv', () => {
  it('reads Spanish Excel files (semicolons, BOM, CRLF)', () => {
    expect(parseCsv('﻿Nombre;Unidad\r\nTomate;kg\r\n')).toEqual([
      ['Nombre', 'Unidad'],
      ['Tomate', 'kg'],
    ])
  })

  it('detects commas and tabs from the header line', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('handles quotes, escaped quotes, separators and line breaks inside cells', () => {
    expect(parseCsv('name;notes\n"Queso ""curado""";"uno; dos\ntres"\n')).toEqual([
      ['name', 'notes'],
      ['Queso "curado"', 'uno; dos\ntres'],
    ])
  })

  it('keeps empty cells and skips blank lines', () => {
    expect(parseCsv('a;b;c\n\n1;;3\n;;\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ])
  })

  it('reads back what the app exports', () => {
    const rows = [
      ['Nombre', 'Notas'],
      ['=Peligro', 'línea 1\nlínea 2'],
    ]
    expect(parseCsv(csvDocument(rows))).toEqual([
      ['Nombre', 'Notas'],
      ["'=Peligro", 'línea 1\nlínea 2'],
    ])
  })
})
