/**
 * Reads a spreadsheet saved as CSV (Excel, Numbers, Google Sheets, LibreOffice): UTF-8 with or
 * without BOM, `;` (Spanish/Italian Excel), `,` or tab separated, quoted cells with "" escapes and
 * line breaks inside quotes. Empty lines are skipped.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '')
  const delimiter = detectDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let i = 0
  const pushRow = () => {
    row.push(cell)
    if (row.some((c) => c.trim() !== '')) rows.push(row)
    row = []
    cell = ''
  }
  while (i < text.length) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        quoted = false
      } else {
        cell += ch
      }
      i += 1
      continue
    }
    if (ch === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      pushRow()
      if (ch === '\r' && text[i + 1] === '\n') i += 1
    } else {
      cell += ch
    }
    i += 1
  }
  if (cell !== '' || row.length) pushRow()
  return rows
}

/** The separator used in the header line (outside quotes): `;`, `,` or tab. */
function detectDelimiter(text: string): string {
  let quoted = false
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 }
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && (ch === '\n' || ch === '\r')) break
    else if (!quoted && ch in counts) counts[ch]! += 1
  }
  const best = Object.entries(counts).toSorted((x, y) => y[1] - x[1])[0]!
  return best[1] > 0 ? best[0] : ';'
}
