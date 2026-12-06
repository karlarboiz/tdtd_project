import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageContainer } from '../../layouts/PageContainer'
import { listClasses } from '../../api/classesApi'
import { listStudentsByClass } from '../../api/studentsApi'
import { getActiveSchoolYear } from '../../api/schoolYearApi'
import { formatClassShiftLabel } from '../../lib/classShift'
import { ApiError } from '../../lib/http'
import {
  bodyMutedClass,
  errorAlertClass,
  formInputClasses,
  formLabelClass,
} from '@/lib/uiClasses'
import {
  downloadFilledWorkbook,
  loadReportWorkbook,
  readSheetGrid,
  type ReportWorkbookSession,
} from '@/lib/reportWorkbook'
import {
  assignColumn,
  clearCell,
  clearColumn,
  dropOnCell,
  emptyMapping,
  placedCells,
  setStartRow,
  summarizeFill,
  type ColumnFieldKey,
  type ReportDragPayload,
  type ReportMapping,
  type ReportStudent,
} from '@/lib/reportMapping'
import { ReportSheetGrid } from '../../components/ReportSheetGrid/ReportSheetGrid'
import { ReportFieldTray } from '../../components/ReportFieldTray/ReportFieldTray'
import { ReportFillSummary } from '../../components/ReportFillSummary/ReportFillSummary'
import type { ClassRow, StudentRow } from '@/types/schema'

const COLUMN_FIELDS: { value: ColumnFieldKey; label: string }[] = [
  { value: 'firstName', label: 'First name' },
  { value: 'middleName', label: 'Middle name' },
  { value: 'lastName', label: 'Last name' },
  { value: 'fullName', label: 'Full name' },
  { value: 'birthDate', label: 'Birth date' },
  { value: 'gender', label: 'Gender' },
]

const columnFields = COLUMN_FIELDS.map((field) => ({
  payload: { kind: 'column' as const, field: field.value },
  label: field.label,
  hint: 'Every student',
}))

const headerFields = [
  {
    payload: { kind: 'header' as const, field: 'className' as const },
    label: 'Class name',
    hint: 'This cell only',
  },
  {
    payload: { kind: 'header' as const, field: 'schoolYear' as const },
    label: 'School year',
    hint: 'This cell only',
  },
]

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message) return err.message
  if (err instanceof Error && err.message) return err.message
  return fallback
}

function isColumnFieldKey(value: string): value is ColumnFieldKey {
  return COLUMN_FIELDS.some((field) => field.value === value)
}

function studentLabel(student: StudentRow): string {
  return [student.firstName, student.middleName, student.lastName]
    .filter((part): part is string => Boolean(part))
    .join(' ')
}

function toReportStudents(rows: StudentRow[]): ReportStudent[] {
  return rows.map((student) => ({
    id: student.id,
    firstName: student.firstName,
    middleName: student.middleName,
    lastName: student.lastName,
    birthDate: student.birthDate,
    gender: student.gender,
  }))
}

export function ExcelReport() {
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [classesStatus, setClassesStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  )
  const [selectedClassId, setSelectedClassId] = useState('')
  const [students, setStudents] = useState<StudentRow[]>([])
  const [schoolYearLabel, setSchoolYearLabel] = useState('')
  const [session, setSession] = useState<ReportWorkbookSession | null>(null)
  const [sheetName, setSheetName] = useState('')
  const [grid, setGrid] = useState<ReturnType<typeof readSheetGrid> | null>(null)
  const [mapping, setMapping] = useState<ReportMapping>(() => emptyMapping())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await listClasses()
        if (cancelled) return
        setClasses(list)
        setSelectedClassId((current) => {
          if (current && list.some((row) => row.id === current)) return current
          return list[0]?.id ?? ''
        })
        setClassesStatus('ready')
      } catch (err) {
        if (cancelled) return
        setClasses([])
        setClassesStatus('error')
        setError(errorMessage(err, 'Could not load classes.'))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const year = await getActiveSchoolYear()
        if (!cancelled) setSchoolYearLabel(year.label)
      } catch {
        if (!cancelled) setSchoolYearLabel('')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!selectedClassId) {
      setStudents([])
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const list = await listStudentsByClass(selectedClassId)
        if (cancelled) return
        const sorted = [...list].sort((a, b) => {
          const byLast = a.lastName.localeCompare(b.lastName)
          if (byLast !== 0) return byLast
          return a.firstName.localeCompare(b.firstName)
        })
        setStudents(sorted)
      } catch (err) {
        if (cancelled) return
        setStudents([])
        setError(errorMessage(err, 'Could not load students.'))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedClassId])

  const selectedClass = classes.find((row) => row.id === selectedClassId)
  const className = selectedClass?.name ?? ''
  const reportStudents = toReportStudents(students)
  const fillInput = {
    mapping,
    students: reportStudents,
    className,
    schoolYear: schoolYearLabel,
  }
  const placements = placedCells(fillInput)
  const summary = summarizeFill(fillInput)
  const columnFills = mapping.columnFills.map((fill) => ({
    col: fill.col,
    label:
      COLUMN_FIELDS.find((field) => field.value === fill.field)?.label ??
      fill.field,
  }))
  const studentChips = students.map((student) => ({
    payload: { kind: 'student' as const, studentId: student.id },
    label: studentLabel(student),
    hint: 'This cell only',
  }))
  const cellFillOptions = [
    { value: 'className', label: 'Class name' },
    { value: 'schoolYear', label: 'School year' },
    ...students.map((student) => ({
      value: `student:${student.id}`,
      label: studentLabel(student),
    })),
  ]

  function onClassChange(classId: string) {
    setError(null)
    setSelectedClassId(classId)
    setMapping(emptyMapping())
  }

  async function onReportFile(file: File) {
    setError(null)
    try {
      const next = await loadReportWorkbook(file)
      const firstSheet = next.sheetNames[0]
      if (!firstSheet) {
        setError('The workbook has no sheets.')
        return
      }
      const nextGrid = readSheetGrid(next, firstSheet)
      setSession(next)
      setSheetName(firstSheet)
      setMapping(emptyMapping())
      setGrid(nextGrid)
    } catch (err) {
      setError(errorMessage(err, 'Could not read that workbook.'))
    }
  }

  function onSheetChange(name: string) {
    if (!session) return
    try {
      const nextGrid = readSheetGrid(session, name)
      setError(null)
      setSheetName(name)
      setMapping(emptyMapping())
      setGrid(nextGrid)
    } catch (err) {
      setError(errorMessage(err, 'Could not read that sheet.'))
    }
  }

  function onMarkStartRow(row: number) {
    setMapping((current) => setStartRow(current, row))
  }

  function onColumnMenu(col: number, value: string) {
    if (value === '') {
      setMapping((current) => clearColumn(current, col))
      return
    }
    if (isColumnFieldKey(value)) {
      setMapping((current) => assignColumn(current, col, value))
    }
  }

  function onCellMenu(row: number, col: number, value: string) {
    if (value === '') {
      setMapping((current) => clearCell(current, row, col))
      return
    }
    if (value === 'className') {
      setMapping((current) =>
        dropOnCell(current, { row, col, kind: 'className' }),
      )
      return
    }
    if (value === 'schoolYear') {
      setMapping((current) =>
        dropOnCell(current, { row, col, kind: 'schoolYear' }),
      )
      return
    }
    if (value.startsWith('student:')) {
      setMapping((current) =>
        dropOnCell(current, {
          row,
          col,
          kind: 'student',
          studentId: value.slice('student:'.length),
        }),
      )
    }
  }

  function onGridDrop(
    target: { row: number; col: number; zone: 'column' | 'cell' },
    payload: ReportDragPayload,
  ) {
    if (payload.kind === 'column') {
      setMapping((current) => assignColumn(current, target.col, payload.field))
      return
    }
    if (target.zone === 'column') return
    if (payload.kind === 'header') {
      if (payload.field === 'className') {
        setMapping((current) =>
          dropOnCell(current, {
            row: target.row,
            col: target.col,
            kind: 'className',
          }),
        )
        return
      }
      setMapping((current) =>
        dropOnCell(current, {
          row: target.row,
          col: target.col,
          kind: 'schoolYear',
        }),
      )
      return
    }
    setMapping((current) =>
      dropOnCell(current, {
        row: target.row,
        col: target.col,
        kind: 'student',
        studentId: payload.studentId,
      }),
    )
  }

  function onDownload() {
    if (!session || !sheetName) return
    try {
      downloadFilledWorkbook(
        session,
        sheetName,
        placedCells({
          mapping,
          students: reportStudents,
          className,
          schoolYear: schoolYearLabel,
        }),
      )
    } catch (err) {
      setError(errorMessage(err, 'Could not download the workbook.'))
    }
  }

  return (
    <PageContainer variant="wide">
      <header className="mb-6 lg:mb-8">
        <h1 className="text-xl font-semibold text-slate-900">Excel report</h1>
        <p className={`mt-1 max-w-2xl ${bodyMutedClass}`}>
          Upload the school Excel report, then drag student details onto its
          rows and columns. The class roster stays in the app.
        </p>
      </header>

      {error ? (
        <p className={`mb-4 ${errorAlertClass}`} role="alert">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {classesStatus === 'loading' ? (
          <p className={bodyMutedClass}>Loading classes…</p>
        ) : classesStatus === 'ready' && classes.length === 0 ? (
          <div>
            <p className="text-slate-700">
              Register a class before filling a report.
            </p>
            <Link
              to="/classes"
              className="mt-4 inline-block rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
            >
              Classes &amp; students
            </Link>
          </div>
        ) : classesStatus === 'ready' ? (
          <div>
            <label className={formLabelClass} htmlFor="reports-class">
              Class
            </label>
            <select
              id="reports-class"
              className={`mt-2 py-3 ${formInputClasses()}`}
              value={selectedClassId}
              onChange={(event) => onClassChange(event.target.value)}
            >
              {classes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} · {formatClassShiftLabel(row.shift)}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div>
          <label className={formLabelClass} htmlFor="reports-file">
            Excel report
          </label>
          <input
            id="reports-file"
            type="file"
            accept=".xlsx,.xls"
            className={`mt-2 py-2 ${formInputClasses()}`}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void onReportFile(file)
            }}
          />
        </div>

        {session ? (
          <div>
            <label className={formLabelClass} htmlFor="reports-sheet">
              Sheet
            </label>
            <select
              id="reports-sheet"
              className={`mt-2 py-3 ${formInputClasses()}`}
              value={sheetName}
              onChange={(event) => onSheetChange(event.target.value)}
            >
              {session.sheetNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </section>

      <div className="mt-8 flex flex-col gap-8 lg:grid lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-4">
          <ReportFieldTray
            columnFields={columnFields}
            headerFields={headerFields}
            students={studentChips}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-8 lg:col-span-8">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {grid ? (
              <ReportSheetGrid
                rows={grid.rows}
                truncated={grid.truncated}
                startRow={mapping.startRow}
                studentCount={students.length}
                columnFills={columnFills}
                placements={placements}
                columnFillOptions={COLUMN_FIELDS}
                cellFillOptions={cellFillOptions}
                onMarkStartRow={onMarkStartRow}
                onGridDrop={onGridDrop}
                onColumnMenu={onColumnMenu}
                onCellMenu={onCellMenu}
              />
            ) : (
              <p className={bodyMutedClass}>
                Upload an Excel report to place student details on its rows
                and columns.
              </p>
            )}
          </section>

          <ReportFillSummary
            columnCount={summary.columnCount}
            headerCellCount={summary.headerCellCount}
            studentCount={summary.studentCount}
            placedCount={summary.placedCount}
            ready={summary.ready}
            onDownload={onDownload}
          />
        </div>
      </div>
    </PageContainer>
  )
}
