# Reports — function documentation

Fill an existing Excel report from a class roster. The teacher uploads a workbook, maps columns and cells, and downloads a filled copy.

**Canonical contract:** [reports.md](../schemas/reports.md) (**no new tables**, no API)

**UI route:** `/reports`

**Entry point:** App nav **Reports**, between Scores and Student Lab.

---

## Entry RPT-001 — Excel report filler

**Date:** 2026-12-06

**Summary:** A teacher uploads an existing `.xlsx` or `.xls` report, maps roster fields onto the sheet, and downloads a filled copy. The server stores nothing new.

**Reason:** Class lists already live in the app, and school reports already live in Excel. Filling those sheets by hand repeats the same names, birth dates, and genders. The filler writes a copy in the browser and leaves the database unchanged.

**What changed:**

- **`/reports`** is in the hamburger nav between Scores and Student Lab.
- The teacher uploads an existing `.xlsx` or `.xls` file, picks a class and a sheet, and clicks the first student row.
- Column fields — first name, middle name, last name, full name, birth date, and gender — drag onto a column. The roster fills that column in last-name order.
- Class name, the active school year, and a single student full name drop onto one cell.
- Gender is written Male, Female, or Other. An empty middle name leaves the template cell as it was.
- Download writes a copy. The server stores nothing new. There are no new tables and no new API.
- On a phone, each column offers **Fill with…** and each cell offers **Cell…**.

**Files involved:**

- `.cursor/schemas/reports.md`
- `.cursor/documentation/Reports-Function-Doc.md`
- `tdtd-frontend/src/pages/Reports/Reports.tsx`
- `tdtd-frontend/src/components/ReportSheetGrid/ReportSheetGrid.tsx`
- `tdtd-frontend/src/components/ReportFieldTray/ReportFieldTray.tsx`
- `tdtd-frontend/src/components/ReportFillSummary/ReportFillSummary.tsx`
- `tdtd-frontend/src/lib/reportWorkbook.ts`
- `tdtd-frontend/src/lib/reportMapping.ts`
- `tdtd-frontend/src/App.tsx`
- `tdtd-frontend/src/layouts/AppShell.tsx`

**Schemas involved:**

- [reports.md](../schemas/reports.md) — no tables
