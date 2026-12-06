import type { StudentGenderCode } from '@/types/schema'

export const REPORT_DRAG_MIME = 'application/x-tdtd-report'

export type ColumnFieldKey =
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'fullName'
  | 'birthDate'
  | 'gender'

export type HeaderFieldKey = 'className' | 'schoolYear'

export type ReportDragPayload =
  | { kind: 'column'; field: ColumnFieldKey }
  | { kind: 'header'; field: HeaderFieldKey }
  | { kind: 'student'; studentId: string }

export type ColumnFill = { col: number; field: ColumnFieldKey }

export type CellDrop =
  | { row: number; col: number; kind: 'className' }
  | { row: number; col: number; kind: 'schoolYear' }
  | { row: number; col: number; kind: 'student'; studentId: string }

export type ReportMapping = {
  startRow: number | null
  columnFills: ColumnFill[]
  cellDrops: CellDrop[]
}

export type ReportStudent = {
  id: string
  firstName: string
  middleName?: string
  lastName: string
  birthDate: string
  gender: StudentGenderCode
}

export type PlacedCell = { row: number; col: number; text: string }

export type ReportFillSummary = {
  columnCount: number
  headerCellCount: number
  studentCount: number
  placedCount: number
  ready: boolean
}

const GENDER_LABEL: Record<StudentGenderCode, string> = {
  M: 'Male',
  F: 'Female',
  O: 'Other',
}

function cloneFill(fill: ColumnFill): ColumnFill {
  return { col: fill.col, field: fill.field }
}

function cloneDrop(drop: CellDrop): CellDrop {
  if (drop.kind === 'student') {
    return {
      row: drop.row,
      col: drop.col,
      kind: 'student',
      studentId: drop.studentId,
    }
  }
  return { row: drop.row, col: drop.col, kind: drop.kind }
}

function fullName(student: ReportStudent): string {
  return [student.firstName, student.middleName, student.lastName]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ')
}

function columnText(student: ReportStudent, field: ColumnFieldKey): string {
  switch (field) {
    case 'firstName':
      return student.firstName.trim()
    case 'middleName':
      return (student.middleName ?? '').trim()
    case 'lastName':
      return student.lastName.trim()
    case 'birthDate':
      return student.birthDate.trim()
    case 'fullName':
      return fullName(student)
    case 'gender':
      return GENDER_LABEL[student.gender]
  }
}

/**
 * `ignore` — unknown student; the drop does not affect the cell.
 * `clear` — the drop wins, but its text is empty so nothing is written.
 * `place` — the drop wins and writes `text`.
 */
type DropResolution =
  | { action: 'ignore' }
  | { action: 'clear' }
  | { action: 'place'; text: string }

function resolveDrop(
  drop: CellDrop,
  studentsById: ReadonlyMap<string, ReportStudent>,
  className: string,
  schoolYear: string,
): DropResolution {
  if (drop.kind === 'student') {
    const student = studentsById.get(drop.studentId)
    if (!student) return { action: 'ignore' }
    const text = fullName(student)
    return text === '' ? { action: 'clear' } : { action: 'place', text }
  }
  const text = drop.kind === 'className' ? className : schoolYear
  return text.trim() === '' ? { action: 'clear' } : { action: 'place', text }
}

function cellKey(row: number, col: number): string {
  return `${row}:${col}`
}

export function emptyMapping(): ReportMapping {
  return { startRow: null, columnFills: [], cellDrops: [] }
}

export function setStartRow(mapping: ReportMapping, row: number): ReportMapping {
  return {
    startRow: row,
    columnFills: mapping.columnFills.map(cloneFill),
    cellDrops: mapping.cellDrops.map(cloneDrop),
  }
}

export function assignColumn(
  mapping: ReportMapping,
  col: number,
  field: ColumnFieldKey,
): ReportMapping {
  return {
    startRow: mapping.startRow,
    columnFills: [
      ...mapping.columnFills
        .filter((fill) => fill.col !== col && fill.field !== field)
        .map(cloneFill),
      { col, field },
    ],
    cellDrops: mapping.cellDrops.map(cloneDrop),
  }
}

export function clearColumn(mapping: ReportMapping, col: number): ReportMapping {
  return {
    startRow: mapping.startRow,
    columnFills: mapping.columnFills.filter((fill) => fill.col !== col).map(cloneFill),
    cellDrops: mapping.cellDrops.map(cloneDrop),
  }
}

export function dropOnCell(mapping: ReportMapping, drop: CellDrop): ReportMapping {
  return {
    startRow: mapping.startRow,
    columnFills: mapping.columnFills.map(cloneFill),
    cellDrops: [
      ...mapping.cellDrops
        .filter((existing) => existing.row !== drop.row || existing.col !== drop.col)
        .map(cloneDrop),
      cloneDrop(drop),
    ],
  }
}

export function clearCell(
  mapping: ReportMapping,
  row: number,
  col: number,
): ReportMapping {
  return {
    startRow: mapping.startRow,
    columnFills: mapping.columnFills.map(cloneFill),
    cellDrops: mapping.cellDrops
      .filter((drop) => drop.row !== row || drop.col !== col)
      .map(cloneDrop),
  }
}

export function placedCells(input: {
  mapping: ReportMapping
  students: ReportStudent[]
  className: string
  schoolYear: string
}): PlacedCell[] {
  const { mapping, students, className, schoolYear } = input
  const studentsById = new Map(students.map((student) => [student.id, student]))
  const cells = new Map<string, PlacedCell>()

  if (mapping.startRow !== null) {
    const startRow = mapping.startRow
    for (const fill of mapping.columnFills) {
      students.forEach((student, index) => {
        const text = columnText(student, fill.field)
        if (text === '') return
        const row = startRow + index
        cells.set(cellKey(row, fill.col), { row, col: fill.col, text })
      })
    }
  }

  for (const drop of mapping.cellDrops) {
    const resolved = resolveDrop(drop, studentsById, className, schoolYear)
    const key = cellKey(drop.row, drop.col)
    if (resolved.action === 'ignore') continue
    if (resolved.action === 'clear') {
      cells.delete(key)
      continue
    }
    cells.set(key, { row: drop.row, col: drop.col, text: resolved.text })
  }

  return [...cells.values()]
}

export function summarizeFill(input: {
  mapping: ReportMapping
  students: ReportStudent[]
  className: string
  schoolYear: string
}): ReportFillSummary {
  const placedCount = placedCells(input).length
  return {
    columnCount: input.mapping.columnFills.length,
    headerCellCount: input.mapping.cellDrops.filter(
      (drop) => drop.kind === 'className' || drop.kind === 'schoolYear',
    ).length,
    studentCount: input.students.length,
    placedCount,
    ready: placedCount > 0,
  }
}
