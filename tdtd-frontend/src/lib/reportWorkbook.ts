import * as XLSX from 'xlsx'

export type ReportWorkbookSession = {
  fileName: string
  sheetNames: string[]
  workbook: XLSX.WorkBook
}

export type SheetGrid = {
  name: string
  rowCount: number
  colCount: number
  rows: string[][]
  truncated: boolean
}

function cellText(value: unknown): string {
  if (value == null) return ''
  return String(value).trim()
}

/** Displayed size is the used range capped by max, and at least 1 so an empty sheet still has a drop target. */
function displayedCount(sourceCount: number, maxCount: number): number {
  return Math.max(1, Math.min(sourceCount, maxCount))
}

function filledDownloadName(fileName: string): string {
  const match = /^(.*)(\.xlsx|\.xls)$/i.exec(fileName)
  if (!match) return `${fileName}-filled.xlsx`
  return `${match[1]}-filled${match[2]}`
}

function expandSheetRef(sheet: XLSX.WorkSheet, row: number, col: number): void {
  const cell = { r: row, c: col }
  const current = sheet['!ref']
  if (typeof current !== 'string' || current.length === 0) {
    sheet['!ref'] = XLSX.utils.encode_range({ s: cell, e: cell })
    return
  }
  const range = XLSX.utils.decode_range(current)
  let changed = false
  if (row < range.s.r) {
    range.s.r = row
    changed = true
  }
  if (col < range.s.c) {
    range.s.c = col
    changed = true
  }
  if (row > range.e.r) {
    range.e.r = row
    changed = true
  }
  if (col > range.e.c) {
    range.e.c = col
    changed = true
  }
  if (changed) sheet['!ref'] = XLSX.utils.encode_range(range)
}

export async function loadReportWorkbook(file: File): Promise<ReportWorkbookSession> {
  const buf = await file.arrayBuffer()
  const workbook = XLSX.read(buf, { type: 'array', cellDates: true })
  const sheetNames = workbook.SheetNames
  if (sheetNames.length === 0) {
    throw new Error('The workbook has no sheets.')
  }
  return {
    fileName: file.name,
    sheetNames: sheetNames.slice(),
    workbook,
  }
}

export function readSheetGrid(
  session: ReportWorkbookSession,
  sheetName: string,
  maxRows = 60,
  maxCols = 16,
): SheetGrid {
  const sheet = session.workbook.Sheets[sheetName]
  if (!sheet) {
    throw new Error('Could not read that sheet.')
  }

  // Formatting dates and numbers can write cell.w. Read a copy so the session workbook stays intact.
  const parsed = XLSX.utils.sheet_to_json<unknown[]>(structuredClone(sheet), {
    header: 1,
    defval: '',
    raw: false,
  })

  let sourceColCount = 0
  for (const row of parsed) {
    if (Array.isArray(row) && row.length > sourceColCount) sourceColCount = row.length
  }
  const sourceRowCount = parsed.length
  const truncated = sourceRowCount > maxRows || sourceColCount > maxCols
  const rowCount = displayedCount(sourceRowCount, maxRows)
  const colCount = displayedCount(sourceColCount, maxCols)

  const rows: string[][] = []
  for (let r = 0; r < rowCount; r++) {
    const source = parsed[r]
    const sourceRow = Array.isArray(source) ? source : []
    const line: string[] = []
    for (let c = 0; c < colCount; c++) {
      line.push(cellText(sourceRow[c]))
    }
    rows.push(line)
  }

  return {
    name: sheetName,
    rowCount,
    colCount,
    rows,
    truncated,
  }
}

export function downloadFilledWorkbook(
  session: ReportWorkbookSession,
  sheetName: string,
  placements: { row: number; col: number; text: string }[],
): void {
  // XLSX.write stamps !comments and workbook props onto its input, so write a detached copy.
  const clone = XLSX.read(
    XLSX.write(structuredClone(session.workbook), { type: 'array', bookType: 'xlsx' }),
    { type: 'array' },
  )
  const sheet = clone.Sheets[sheetName]
  if (!sheet) {
    throw new Error('Could not read that sheet.')
  }

  for (const placement of placements) {
    if (placement.text.trim() === '') continue
    const address = XLSX.utils.encode_cell({ r: placement.row, c: placement.col })
    sheet[address] = { t: 's', v: placement.text }
    expandSheetRef(sheet, placement.row, placement.col)
  }

  XLSX.writeFile(clone, filledDownloadName(session.fileName))
}
