import { bodyMutedClass, primaryButtonClass } from '@/lib/uiClasses'

export type ReportFillSummaryProps = {
  columnCount: number
  headerCellCount: number
  studentCount: number
  placedCount: number
  ready: boolean
  onDownload: () => void
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function ReportFillSummary(props: ReportFillSummaryProps) {
  const {
    columnCount,
    headerCellCount,
    studentCount,
    placedCount,
    ready,
    onDownload,
  } = props

  const summary = `${countLabel(studentCount, 'student is', 'students are')} in the class, ${countLabel(columnCount, 'column is', 'columns are')} filled, ${countLabel(headerCellCount, 'single header cell is', 'single header cells are')} set (class name or school year), and ${countLabel(placedCount, 'cell', 'cells')} will be written.`

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Ready to download</h2>
      <p className={`mt-2 ${bodyMutedClass}`}>{summary}</p>
      <button
        type="button"
        className={`mt-4 px-4 py-2.5 text-sm ${primaryButtonClass}`}
        onClick={onDownload}
        disabled={!ready}
      >
        Download filled workbook
      </button>
    </section>
  )
}
