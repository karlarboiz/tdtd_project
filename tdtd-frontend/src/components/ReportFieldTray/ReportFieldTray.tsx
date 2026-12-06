import type { DragEvent } from 'react'
import { REPORT_DRAG_MIME, type ReportDragPayload } from '@/lib/reportMapping'
import { bodyMutedClass, formLabelClass } from '@/lib/uiClasses'

export type ReportFieldChip = {
  payload: ReportDragPayload
  label: string
  hint: string
}

export type ReportFieldTrayProps = {
  columnFields: ReportFieldChip[]
  headerFields: ReportFieldChip[]
  students: ReportFieldChip[]
}

type ChipTone = 'column' | 'header' | 'student'

function chipKey(chip: ReportFieldChip, index: number): string {
  const { payload } = chip
  if (payload.kind === 'student') return `student:${payload.studentId}:${index}`
  return `${payload.kind}:${payload.field}:${index}`
}

function startFieldDrag(
  event: DragEvent<HTMLButtonElement>,
  payload: ReportDragPayload,
) {
  event.dataTransfer.setData(REPORT_DRAG_MIME, JSON.stringify(payload))
  event.dataTransfer.effectAllowed = 'copy'
}

const toneButtonClass: Record<ChipTone, string> = {
  column:
    'group inline-flex max-w-full flex-col items-start gap-1 rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
  header:
    'group inline-flex max-w-full flex-col items-start gap-1 rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary',
  student:
    'group flex w-full flex-col items-start gap-0.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400',
}

const toneLabelClass: Record<ChipTone, string> = {
  column:
    'rounded-full bg-primary px-3 py-1 text-sm font-semibold text-white transition group-hover:bg-indigo-600',
  header:
    'rounded-full border-2 border-secondary bg-white px-3 py-1 text-sm font-semibold text-secondary transition group-hover:bg-teal-50',
  student: 'text-sm font-medium text-slate-900',
}

function FieldChipButton({
  chip,
  tone,
}: {
  chip: ReportFieldChip
  tone: ChipTone
}) {
  return (
    <button
      type="button"
      draggable
      className={toneButtonClass[tone]}
      onDragStart={(event) => startFieldDrag(event, chip.payload)}
    >
      <span className={toneLabelClass[tone]}>{chip.label}</span>
      <span className="text-xs text-slate-500">{chip.hint}</span>
    </button>
  )
}

function FieldGroup({
  title,
  chips,
  tone,
  scroll = false,
  emptyMessage,
}: {
  title: string
  chips: ReportFieldChip[]
  tone: ChipTone
  scroll?: boolean
  emptyMessage?: string
}) {
  return (
    <div>
      <h3 className={formLabelClass}>{title}</h3>
      {chips.length === 0 && emptyMessage ? (
        <p className="mt-2 text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <ul
          className={
            scroll
              ? 'mt-2 flex max-h-64 flex-col gap-2 overflow-y-auto'
              : 'mt-2 flex flex-wrap gap-2'
          }
        >
          {chips.map((chip, index) => (
            <li key={chipKey(chip, index)} className={scroll ? 'min-w-0' : 'max-w-full'}>
              <FieldChipButton chip={chip} tone={tone} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ReportFieldTray({
  columnFields,
  headerFields,
  students,
}: ReportFieldTrayProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Drag onto the sheet</h2>
      <p className={`mt-1 ${bodyMutedClass}`}>
        Drop a column field on a column to fill every student. Drop class, school
        year, or one student onto a single cell.
      </p>
      <div className="mt-5 flex flex-col gap-5">
        <FieldGroup title="Columns" chips={columnFields} tone="column" />
        <FieldGroup title="Single cells" chips={headerFields} tone="header" />
        <FieldGroup
          title="One student"
          chips={students}
          tone="student"
          scroll
          emptyMessage="This class has no students yet."
        />
      </div>
    </section>
  )
}
