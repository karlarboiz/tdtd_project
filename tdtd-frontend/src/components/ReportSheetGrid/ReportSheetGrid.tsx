import { useId, type DragEvent } from 'react'
import { REPORT_DRAG_MIME, type ReportDragPayload } from '@/lib/reportMapping'
import { bodyMutedClass, formLabelInlineClass } from '@/lib/uiClasses'

export type ReportSheetGridProps = {
  rows: string[][]
  truncated: boolean
  startRow: number | null
  studentCount: number
  columnFills: { col: number; label: string }[]
  placements: { row: number; col: number; text: string }[]
  columnFillOptions: { value: string; label: string }[]
  cellFillOptions: { value: string; label: string }[]
  onMarkStartRow: (row: number) => void
  onGridDrop: (
    target: { row: number; col: number; zone: 'column' | 'cell' },
    payload: ReportDragPayload,
  ) => void
  onColumnMenu: (col: number, value: string) => void
  onCellMenu: (row: number, col: number, value: string) => void
}

const menuClass =
  'w-full rounded-lg border border-slate-200 bg-neutral-bg px-1 py-1 text-xs text-slate-900 outline-none ring-secondary focus:ring-2'

function columnLetter(index: number): string {
  let n = index + 1
  let letters = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    letters = String.fromCharCode(65 + rem) + letters
    n = Math.floor((n - 1) / 26)
  }
  return letters
}

function columnMenuValue(
  col: number,
  columnFills: { col: number; label: string }[],
  columnFillOptions: { value: string; label: string }[],
): string {
  const fill = columnFills.find((item) => item.col === col)
  if (!fill) return ''
  const match = columnFillOptions.find(
    (option) => option.value === fill.label || option.label === fill.label,
  )
  return match?.value ?? ''
}

function readDragPayload(event: DragEvent): ReportDragPayload | null {
  const raw = event.dataTransfer.getData(REPORT_DRAG_MIME)
  if (raw === '') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return null
    return parsed as ReportDragPayload
  } catch {
    return null
  }
}

function rowInRoster(
  row: number,
  startRow: number | null,
  studentCount: number,
): boolean {
  if (startRow === null || studentCount <= 0) return false
  return row >= startRow && row < startRow + studentCount
}

export function ReportSheetGrid({
  rows,
  truncated,
  startRow,
  studentCount,
  columnFills,
  placements,
  columnFillOptions,
  cellFillOptions,
  onMarkStartRow,
  onGridDrop,
  onColumnMenu,
  onCellMenu,
}: ReportSheetGridProps) {
  const sheetLabelId = useId()

  let columnCount = 0
  for (const row of rows) columnCount = Math.max(columnCount, row.length)
  for (const fill of columnFills) {
    columnCount = Math.max(columnCount, fill.col + 1)
  }
  for (const placement of placements) {
    columnCount = Math.max(columnCount, placement.col + 1)
  }

  const columns = Array.from({ length: columnCount }, (_, index) => index)
  const placedText = new Map<string, string>()
  for (const placement of placements) {
    placedText.set(`${placement.row}:${placement.col}`, placement.text)
  }

  function allowDrop(event: DragEvent) {
    event.preventDefault()
  }

  function dropOn(
    event: DragEvent<HTMLTableCellElement>,
    target: { row: number; col: number; zone: 'column' | 'cell' },
  ) {
    event.preventDefault()
    const payload = readDragPayload(event)
    if (!payload) return
    onGridDrop(target, payload)
  }

  return (
    <div>
      <p id={sheetLabelId} className={formLabelInlineClass}>
        Sheet
      </p>
      <div className="mt-2 max-h-[32rem] overflow-auto rounded-xl border border-slate-200 bg-white">
        <table
          aria-labelledby={sheetLabelId}
          className="w-max min-w-full border-collapse text-left"
        >
          <thead className="sticky top-0 z-20">
            <tr>
              <th
                scope="col"
                className="sticky left-0 top-0 z-30 border border-slate-200 bg-neutral-bg px-2 py-2"
              >
                <span className="sr-only">Row</span>
              </th>
              {columns.map((col) => {
                const letter = columnLetter(col)
                const menuValue = columnMenuValue(col, columnFills, columnFillOptions)
                return (
                  <th
                    key={col}
                    scope="col"
                    className="sticky top-0 min-w-[7.5rem] border border-slate-200 bg-neutral-bg px-1 py-1 align-bottom"
                    onDragOver={allowDrop}
                    onDrop={(event) =>
                      dropOn(event, { row: 0, col, zone: 'column' })
                    }
                  >
                    <span className="block text-center text-xs font-semibold text-slate-700">
                      {letter}
                    </span>
                    <select
                      className={`mt-1 ${menuClass}`}
                      aria-label={`Fill column ${letter}`}
                      value={menuValue}
                      onChange={(event) => onColumnMenu(col, event.target.value)}
                    >
                      <option value="">Fill with…</option>
                      {columnFillOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => {
              const roster = rowInRoster(rowIndex, startRow, studentCount)
              const displayRow = rowIndex + 1
              const rowBg = roster ? 'bg-teal-50' : 'bg-white'
              return (
                <tr key={rowIndex}>
                  <th
                    scope="row"
                    className={`sticky left-0 z-10 border border-slate-200 px-1 py-1 text-center ${rowBg}`}
                  >
                    <button
                      type="button"
                      className="min-w-8 rounded-md px-1.5 py-1 text-xs font-semibold text-slate-700 hover:bg-teal-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary"
                      aria-label={`Student list starts at row ${displayRow}`}
                      onClick={() => onMarkStartRow(rowIndex)}
                    >
                      {displayRow}
                    </button>
                  </th>
                  {columns.map((col) => {
                    const letter = columnLetter(col)
                    const placement = placedText.get(`${rowIndex}:${col}`)
                    const hasPlacement = placement !== undefined
                    const shown = hasPlacement ? placement : (row[col] ?? '')
                    return (
                      <td
                        key={col}
                        className={`min-w-[7.5rem] border border-slate-200 align-top p-1 ${rowBg}`}
                        onDragOver={allowDrop}
                        onDrop={(event) =>
                          dropOn(event, { row: rowIndex, col, zone: 'cell' })
                        }
                      >
                        <div
                          className={
                            hasPlacement
                              ? 'min-h-5 break-words border-l-2 border-secondary pl-1 text-xs font-medium text-slate-900'
                              : 'min-h-5 break-words text-xs text-slate-700'
                          }
                        >
                          {shown}
                        </div>
                        <select
                          className={`mt-1 ${menuClass}`}
                          aria-label={`Fill cell ${letter}${displayRow}`}
                          value=""
                          onChange={(event) =>
                            onCellMenu(rowIndex, col, event.target.value)
                          }
                        >
                          <option value="">Cell…</option>
                          {cellFillOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {truncated ? (
        <p className={`mt-2 ${bodyMutedClass}`}>
          Showing the first 60 rows and 16 columns.
        </p>
      ) : null}
    </div>
  )
}
