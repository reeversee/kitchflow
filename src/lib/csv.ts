/**
 * Spreadsheet-safe CSV: semicolon-separated (Spanish/Italian Excel), quoted when needed, UTF-8 with
 * BOM so Excel opens accents correctly. Cells that a spreadsheet would run as a formula are
 * neutralised with a leading apostrophe; only complete numeric literals ("-18,5") are exempt, so
 * "-1+2" or "\t=cmd" are neutralised too.
 */
export function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value)
  // oxlint-disable-next-line no-control-regex
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? `'${s}` : s
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function csvDocument(rows: readonly (readonly (string | number | null | undefined)[])[]) {
  return `﻿${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`
}

/** A file name fragment: lower case, ASCII letters and digits joined by dashes. */
export const fileSlug = (s: string) =>
  s
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')

/** Saves generated content as a file on the device (nothing leaves it). */
export function downloadFile(name: string, content: string | Blob, type: string) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
