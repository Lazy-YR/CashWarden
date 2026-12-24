import * as XLSX from 'xlsx'

export interface ParsedSheet {
  sheetName: string
  rows: unknown[][]
  sheetNames: string[]
}

function isCsvFile(bytes: ArrayBuffer, hint?: { name?: string; mime?: string }): boolean {
  const name = (hint?.name ?? '').toLowerCase()
  const mime = (hint?.mime ?? '').toLowerCase()
  if (name.endsWith('.csv') || name.endsWith('.txt') || mime.includes('csv') || mime.includes('text/plain')) return true
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || mime.includes('spreadsheet') || mime.includes('excel')) return false
  // No usable hint: workbook files start with a ZIP or OLE signature, plain text does not.
  const probe = new Uint8Array(bytes.slice(0, 4))
  const zip = probe[0] === 0x50 && probe[1] === 0x4b
  const ole = probe[0] === 0xd0 && probe[1] === 0xcf
  return !zip && !ole
}

export function readSheet(bytes: ArrayBuffer, hint?: { name?: string; mime?: string }): ParsedSheet {
  // CSV files are read with raw:true so day-first Indian dates like 05/12/2026
  // stay as text instead of being guessed as US month-first dates. Excel binary
  // files keep their real serial dates.
  const workbook = isCsvFile(bytes, hint)
    ? XLSX.read(new TextDecoder('utf-8').decode(new Uint8Array(bytes)), { type: 'string', raw: true })
    : XLSX.read(new Uint8Array(bytes), { type: 'array', cellDates: false })
  const sheetNames = workbook.SheetNames
  const sheetName = sheetNames[0]
  const sheet = workbook.Sheets[sheetName]
  const rows = sheet ? (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' }) as unknown[][]) : []
  return { sheetName, rows, sheetNames }
}

export function formatCell(value: unknown): string {
  if (value == null || value === '') return ''
  if (value instanceof Date) {
    const y = value.getFullYear()
    const m = String(value.getMonth() + 1).padStart(2, '0')
    const d = String(value.getDate()).padStart(2, '0')
    return `${d}/${m}/${y}`
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(2)
  }
  return String(value)
}

export function rowsToText(rows: unknown[][]): string {
  return rows
    .slice(0, 400)
    .map((r) => r.map(formatCell).join(' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}
