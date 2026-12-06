# Reports schema — client-side Excel fill

## Purpose

Defines the **Excel report filler**: a teacher opens a school spreadsheet (`.xlsx` or `.xls`) as a **layout**, chooses a class, marks the first student row, maps fields onto columns or single cells in the browser, previews the result, and downloads a filled copy.

The file is a layout. It is not a student import. Students stay in SQLite ([core.md](./core.md)). **No new tables. No new API. The workbook is not uploaded to the server.**

Reads the chosen class and its roster from [core.md](./core.md), and the active school year label from [subjects.md](./subjects.md). Does not write those tables. Does not read or write attendance or scores.

---

## Tables

None. No migration. Templates, mappings, and filled workbooks are not stored in `data/teacher_app.sqlite`.

---

## Rules

### Workbook

- Accept `.xlsx` and `.xls` only.
- Parse and fill in the browser. Do not send the workbook to **tdtd-node**.
- Cells the teacher did not map stay as in the file, including cells on sheets they did not mark.
- Download writes a **filled copy**. The source file remains the layout.

### Class and roster

- The teacher chooses one existing class. Filled student rows come from that class only.
- Roster order is **last name, then first name** (same order as `idx_students_sort` in [core.md](./core.md)).
- The teacher marks the **first student row**. Column fields write one student per row downward from that row.

### Column fields

One field maps to one column. Each mapped column is filled once per student, starting at the marked row:

- `firstName`
- `middleName`
- `lastName`
- `fullName`
- `birthDate`
- `gender`

Empty `middleName`: write nothing. Do not clear the template cell.

### Single-cell fields

One value in one cell. These are not repeated down the roster:

- Class name (`classes.name` of the chosen class).
- Active school year label (`school_years.label` where `isActive` is true). When no year is active, write nothing and leave the cell as in the file.
- One student’s full name. The teacher picks which student. That name is written once into the mapped cell.

### Written values

- **Gender** is written as **Male**, **Female**, or **Other** (stored `M` / `F` / `O` in [core.md](./core.md)).
- **Birth date** is written as `YYYY-MM-DD`.
- **Full name** is `firstName`, optional `middleName`, then `lastName`. Omit the middle name when it is empty, including the extra space.

### Mapping lifetime

- Show a preview of the fill until the teacher chooses **Download**.
- Closing the page drops the mapping.
- Picking a new file drops the mapping.
- Do not keep the mapping after that.

---

## Relationships

```
Chosen class (core.md)
└── Students (roster order: last name, then first name)
        └── written into the workbook in the browser

Active school year (subjects.md)
└── label written into one mapped cell
```

No foreign keys. The filled file is not a row in the database.

---

## Indexes

None. No change to `tdtd-node/src/db/migrate.ts`.

---

## API

None. No new routes.

The workbook never goes to the server. The page reads existing data only:

- Class `name` and `GET /api/students?classId=` from [core.md](./core.md).
- Active year `label` from `GET /api/school-years/active` in [subjects.md](./subjects.md).

This is separate from the Excel **student import** in [core.md](./core.md) (a header row of `firstName`, `lastName`, `birthDate`, `gender` that creates students).

---

## Anti-patterns

- Uploading the workbook, or adding an API to fill it on the server.
- New tables for templates, mappings, or generated reports.
- Creating or updating students from the spreadsheet.
- Saving the mapping in SQLite, `localStorage`, or a cookie.
- Mapping more than one field onto the same column, or repeating a single-cell field down the roster.
- Clearing a template cell when `middleName` is empty.
- Writing gender as `M` / `F` / `O`, or a birth date in any format other than `YYYY-MM-DD`.
- Changing cells the teacher did not map.
- Sorting the roster by anything other than last name, then first name.
- Filling attendance totals, or quiz, exam, or participation scores, from this contract.
- Generating an official DepEd form from this contract.

---

## Future extensions

Do not implement yet:

- Attendance totals on the filled sheet.
- Quiz, exam, and participation scores.
- Remembering a template mapping across visits or files.
- Official DepEd form generation.
