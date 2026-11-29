import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listSchoolYears: vi.fn(),
  getActiveSchoolYear: vi.fn(),
  getSchoolYearById: vi.fn(),
  insertSchoolYear: vi.fn(),
  setActiveSchoolYear: vi.fn(),
  listSchoolYearSubjects: vi.fn(),
  insertSchoolYearSubject: vi.fn(),
  schoolYearSubjectExists: vi.fn(),
  getSchoolYearSubjectById: vi.fn(),
  deleteSchoolYearSubjectById: vi.fn(),
  subjectUsedInClassOrScores: vi.fn(),
  isSubjectRegisteredForActiveYear: vi.fn(),
  subjectExists: vi.fn(),
  insertActivityLog: vi.fn(),
  resolveSubjectIdForRegistration: vi.fn(),
}))

vi.mock('../dao/schoolYear.dao.js', () => ({
  listSchoolYears: mocks.listSchoolYears,
  getActiveSchoolYear: mocks.getActiveSchoolYear,
  getSchoolYearById: mocks.getSchoolYearById,
  insertSchoolYear: mocks.insertSchoolYear,
  setActiveSchoolYear: mocks.setActiveSchoolYear,
  listSchoolYearSubjects: mocks.listSchoolYearSubjects,
  insertSchoolYearSubject: mocks.insertSchoolYearSubject,
  schoolYearSubjectExists: mocks.schoolYearSubjectExists,
  getSchoolYearSubjectById: mocks.getSchoolYearSubjectById,
  deleteSchoolYearSubjectById: mocks.deleteSchoolYearSubjectById,
  subjectUsedInClassOrScores: mocks.subjectUsedInClassOrScores,
  isSubjectRegisteredForActiveYear: mocks.isSubjectRegisteredForActiveYear,
}))

vi.mock('../dao/subject.dao.js', () => ({
  subjectExists: mocks.subjectExists,
}))

vi.mock('../dao/activityLog.dao.js', () => ({
  insertActivityLog: mocks.insertActivityLog,
}))

vi.mock('./subject.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./subject.service.js')>()
  return {
    ...actual,
    resolveSubjectIdForRegistration: mocks.resolveSubjectIdForRegistration,
  }
})

import { ACTIVITY_ACTION } from '../constants/ActivityActions.js'
import type { SqliteDatabase } from '../db/sqlite-types.js'
import { HttpError } from '../errors/http-error.js'
import type { SchoolYearSubjectListRow } from '../dao/schoolYear.dao.js'
import type { SchoolYearRow } from '../schema/types.js'
import {
  activateSchoolYear,
  assertSubjectRegisteredForActiveYear,
  createSchoolYear,
  getActiveSchoolYear,
  getSchoolYearOrThrow,
  listRegisteredSubjects,
  listSchoolYears,
  registerSubjectForSchoolYear,
  unregisterSubjectFromSchoolYear,
} from './schoolYear.service.js'

const db = {} as SqliteDatabase
const userId = 'teacher-1'

function expectHttpError(
  run: () => unknown,
  statusCode: number,
  message: string,
): void {
  let caught: unknown
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(HttpError)
  const http = caught as HttpError
  expect(http.statusCode).toBe(statusCode)
  expect(http.message).toBe(message)
}

function schoolYear(overrides: Partial<SchoolYearRow> = {}): SchoolYearRow {
  return {
    id: 'sy-1',
    label: '2025-2026',
    isActive: false,
    createdAt: 1_700_000_000_000,
    ...overrides,
  }
}

function listedSubject(
  overrides: Partial<SchoolYearSubjectListRow> = {},
): SchoolYearSubjectListRow {
  return {
    id: 'reg-1',
    schoolYearId: 'sy-1',
    subjectId: 'sub-1',
    gradeLevel: 'Grade 7',
    createdAt: 1_700_000_000_000,
    subjectName: 'Mathematics',
    ...overrides,
  }
}

function givenYear(row: SchoolYearRow = schoolYear()): SchoolYearRow {
  mocks.getSchoolYearById.mockReturnValue(row)
  return row
}

function savedRowFromInsert(overrides: Partial<SchoolYearRow> = {}): void {
  mocks.getSchoolYearById.mockImplementation(() => {
    const inserted = mocks.insertSchoolYear.mock.calls[0]?.[1] as SchoolYearRow
    return { ...inserted, ...overrides }
  })
}

type InsertedRegistration = {
  id: string
  schoolYearId: string
  subjectId: string
  gradeLevel: string
  createdAt: number
}

function insertedRegistration(): InsertedRegistration {
  const row = mocks.insertSchoolYearSubject.mock.calls[0]?.[1] as
    | InsertedRegistration
    | undefined
  if (!row) {
    throw new Error('expected insertSchoolYearSubject to be called')
  }
  return row
}

function mockListIncludingInsert(subjectName: string): void {
  mocks.listSchoolYearSubjects.mockImplementation(() => {
    const inserted = insertedRegistration()
    return [
      listedSubject({
        id: 'other-reg',
        subjectId: 'other-subject',
        subjectName: 'History',
        gradeLevel: 'Grade 9',
      }),
      listedSubject({
        id: inserted.id,
        schoolYearId: inserted.schoolYearId,
        subjectId: inserted.subjectId,
        gradeLevel: inserted.gradeLevel,
        createdAt: inserted.createdAt,
        subjectName,
      }),
    ]
  })
}

function activityActions(): string[] {
  return mocks.insertActivityLog.mock.calls.map((call) => {
    const row = call[1] as { action: string }
    return row.action
  })
}

describe('schoolYear.service', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  describe('listSchoolYears', () => {
    it('returns the dao rows', () => {
      const rows = [
        schoolYear(),
        schoolYear({ id: 'sy-2', label: '2024-2025' }),
      ]
      mocks.listSchoolYears.mockReturnValue(rows)

      expect(listSchoolYears(db, userId)).toBe(rows)
      expect(mocks.listSchoolYears).toHaveBeenCalledWith(db, userId)
    })
  })

  describe('getActiveSchoolYear', () => {
    it('throws when no school year is active', () => {
      mocks.getActiveSchoolYear.mockReturnValue(undefined)

      expectHttpError(
        () => getActiveSchoolYear(db, userId),
        404,
        'no active school year; create one and set it active',
      )
    })

    it('returns the active row', () => {
      const row = schoolYear({ isActive: true })
      mocks.getActiveSchoolYear.mockReturnValue(row)

      expect(getActiveSchoolYear(db, userId)).toBe(row)
    })
  })

  describe('createSchoolYear', () => {
    it('rejects a missing label', () => {
      expectHttpError(
        () => createSchoolYear(db, userId, {}),
        400,
        'label is required',
      )
      expectHttpError(
        () => createSchoolYear(db, userId, { label: undefined }),
        400,
        'label is required',
      )
      expect(mocks.insertSchoolYear).not.toHaveBeenCalled()
    })

    it('rejects a blank label', () => {
      expectHttpError(
        () => createSchoolYear(db, userId, { label: '' }),
        400,
        'label is required',
      )
      expectHttpError(
        () => createSchoolYear(db, userId, { label: '   ' }),
        400,
        'label is required',
      )
      expect(mocks.insertSchoolYear).not.toHaveBeenCalled()
    })

    it('rejects a non-string label', () => {
      expectHttpError(
        () => createSchoolYear(db, userId, { label: 2025 }),
        400,
        'label is required',
      )
    })

    it('rejects a label that is not YYYY-YYYY', () => {
      expectHttpError(
        () => createSchoolYear(db, userId, { label: '2025-26' }),
        400,
        'label should match YYYY-YYYY (e.g. 2025-2026)',
      )
      expectHttpError(
        () => createSchoolYear(db, userId, { label: '  2025/2026  ' }),
        400,
        'label should match YYYY-YYYY (e.g. 2025-2026)',
      )
      expect(mocks.insertSchoolYear).not.toHaveBeenCalled()
    })

    it('treats undefined, null, and blank dates as omitted', () => {
      const cases: Array<{ startDate: unknown; endDate: unknown }> = [
        { startDate: undefined, endDate: undefined },
        { startDate: null, endDate: null },
        { startDate: '   ', endDate: '' },
        { startDate: '', endDate: '   ' },
        { startDate: null, endDate: undefined },
        { startDate: undefined, endDate: null },
      ]

      for (const dates of cases) {
        const result = createSchoolYear(db, userId, {
          label: '2025-2026',
          startDate: dates.startDate,
          endDate: dates.endDate,
        })
        expect(result.startDate).toBeUndefined()
        expect(result.endDate).toBeUndefined()
      }
    })

    it('rejects a non-string startDate', () => {
      expectHttpError(
        () => createSchoolYear(db, userId, { label: '2025-2026', startDate: 12 }),
        400,
        'startDate must be a string YYYY-MM-DD',
      )
      expect(mocks.insertSchoolYear).not.toHaveBeenCalled()
    })

    it('rejects a non-string endDate', () => {
      expectHttpError(
        () =>
          createSchoolYear(db, userId, {
            label: '2025-2026',
            startDate: '2025-06-01',
            endDate: false,
          }),
        400,
        'endDate must be a string YYYY-MM-DD',
      )
      expect(mocks.insertSchoolYear).not.toHaveBeenCalled()
    })

    it('rejects a startDate that is not YYYY-MM-DD', () => {
      expectHttpError(
        () =>
          createSchoolYear(db, userId, {
            label: '2025-2026',
            startDate: '06/01/2025',
          }),
        400,
        'startDate must be YYYY-MM-DD',
      )
    })

    it('rejects an endDate that is not YYYY-MM-DD', () => {
      expectHttpError(
        () =>
          createSchoolYear(db, userId, {
            label: '2025-2026',
            startDate: null,
            endDate: '2026/03/31',
          }),
        400,
        'endDate must be YYYY-MM-DD',
      )
    })

    it('stores valid startDate and endDate', () => {
      const result = createSchoolYear(db, userId, {
        label: '2025-2026',
        startDate: '2025-06-01',
        endDate: '2026-03-31',
      })

      expect(result.startDate).toBe('2025-06-01')
      expect(result.endDate).toBe('2026-03-31')
      expect(mocks.insertSchoolYear).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          label: '2025-2026',
          startDate: '2025-06-01',
          endDate: '2026-03-31',
          isActive: false,
        }),
      )
    })

    it('returns the saved dao row and logs create when setActive is false', () => {
      savedRowFromInsert({ isActive: false })

      const result = createSchoolYear(db, userId, {
        label: '  2025-2026  ',
        setActive: false,
      })

      expect(result.label).toBe('2025-2026')
      expect(result.isActive).toBe(false)
      expect(result).not.toBe(mocks.insertSchoolYear.mock.calls[0]?.[1])
      expect(mocks.setActiveSchoolYear).not.toHaveBeenCalled()
      expect(activityActions()).toEqual([ACTIVITY_ACTION.SCHOOL_YEAR_CREATED])
      expect(mocks.insertActivityLog.mock.calls[0]?.[1]).toMatchObject({
        summary: 'Created school year 2025-2026',
        metadata: { schoolYearId: result.id },
      })
    })

    it('activates and logs activation when setActive is true and the saved row is active', () => {
      savedRowFromInsert({ isActive: true, updatedAt: 99 })

      const result = createSchoolYear(db, userId, {
        label: '2025-2026',
        setActive: true,
      })

      expect(result.isActive).toBe(true)
      expect(mocks.insertSchoolYear).toHaveBeenCalledWith(
        db,
        expect.objectContaining({ isActive: false, label: '2025-2026' }),
      )
      expect(mocks.setActiveSchoolYear).toHaveBeenCalledWith(
        db,
        userId,
        result.id,
        expect.any(Number),
      )
      expect(activityActions()).toEqual([
        ACTIVITY_ACTION.SCHOOL_YEAR_CREATED,
        ACTIVITY_ACTION.SCHOOL_YEAR_ACTIVATED,
      ])
      expect(mocks.insertActivityLog.mock.calls[1]?.[1]).toMatchObject({
        summary: 'Set active school year to 2025-2026',
        metadata: { schoolYearId: result.id },
      })
    })

    it("treats setActive 'true' as active when the saved row is active", () => {
      savedRowFromInsert({ isActive: true, updatedAt: 100 })

      const result = createSchoolYear(db, userId, {
        label: '2025-2026',
        setActive: 'true',
      })

      expect(result.isActive).toBe(true)
      expect(mocks.setActiveSchoolYear).toHaveBeenCalledWith(
        db,
        userId,
        result.id,
        expect.any(Number),
      )
      expect(activityActions()).toEqual([
        ACTIVITY_ACTION.SCHOOL_YEAR_CREATED,
        ACTIVITY_ACTION.SCHOOL_YEAR_ACTIVATED,
      ])
    })

    it('falls back to the inserted row when getSchoolYearById returns undefined', () => {
      const result = createSchoolYear(db, userId, {
        label: '2024-2025',
        setActive: false,
      })
      const inserted = mocks.insertSchoolYear.mock.calls[0]?.[1] as SchoolYearRow

      expect(mocks.getSchoolYearById).toHaveBeenCalledWith(db, inserted.id, userId)
      expect(result).toBe(inserted)
      expect(result.isActive).toBe(false)
      expect(activityActions()).toEqual([ACTIVITY_ACTION.SCHOOL_YEAR_CREATED])
    })
  })

  describe('activateSchoolYear', () => {
    it('rejects a blank id', () => {
      expectHttpError(
        () => activateSchoolYear(db, userId, '   '),
        400,
        'schoolYearId is required',
      )
      expectHttpError(
        () => activateSchoolYear(db, userId, ''),
        400,
        'schoolYearId is required',
      )
      expect(mocks.getSchoolYearById).not.toHaveBeenCalled()
    })

    it('rejects an unknown school year', () => {
      mocks.getSchoolYearById.mockReturnValue(undefined)

      expectHttpError(
        () => activateSchoolYear(db, userId, 'sy-missing'),
        404,
        'school year not found',
      )
      expect(mocks.setActiveSchoolYear).not.toHaveBeenCalled()
    })

    it('activates the school year and returns the updated row', () => {
      const existing = schoolYear({ isActive: false })
      const updated = schoolYear({ isActive: true, updatedAt: 50 })
      mocks.getSchoolYearById
        .mockReturnValueOnce(existing)
        .mockReturnValueOnce(updated)

      const result = activateSchoolYear(db, userId, '  sy-1  ')

      expect(result).toBe(updated)
      expect(mocks.getSchoolYearById).toHaveBeenNthCalledWith(1, db, 'sy-1', userId)
      expect(mocks.setActiveSchoolYear).toHaveBeenCalledWith(
        db,
        userId,
        'sy-1',
        expect.any(Number),
      )
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SCHOOL_YEAR_ACTIVATED,
          summary: 'Set active school year to 2025-2026',
          metadata: { schoolYearId: 'sy-1' },
        }),
      )
    })

    it('falls back to the existing row when the second read is missing', () => {
      const existing = schoolYear({ id: 'sy-9', label: '2023-2024' })
      mocks.getSchoolYearById
        .mockReturnValueOnce(existing)
        .mockReturnValueOnce(undefined)

      const result = activateSchoolYear(db, userId, 'sy-9')

      expect(result).toBe(existing)
      expect(mocks.setActiveSchoolYear).toHaveBeenCalledWith(
        db,
        userId,
        'sy-9',
        expect.any(Number),
      )
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SCHOOL_YEAR_ACTIVATED,
          summary: 'Set active school year to 2023-2024',
          metadata: { schoolYearId: 'sy-9' },
        }),
      )
    })
  })

  describe('getSchoolYearOrThrow', () => {
    it('rejects a blank id', () => {
      expectHttpError(
        () => getSchoolYearOrThrow(db, userId, '   '),
        400,
        'schoolYearId is required',
      )
      expectHttpError(
        () => getSchoolYearOrThrow(db, userId, ''),
        400,
        'schoolYearId is required',
      )
      expect(mocks.getSchoolYearById).not.toHaveBeenCalled()
    })

    it('rejects an unknown school year', () => {
      mocks.getSchoolYearById.mockReturnValue(undefined)

      expectHttpError(
        () => getSchoolYearOrThrow(db, userId, 'sy-missing'),
        404,
        'school year not found',
      )
    })

    it('returns the school year', () => {
      const row = schoolYear()
      mocks.getSchoolYearById.mockReturnValue(row)

      expect(getSchoolYearOrThrow(db, userId, '  sy-1  ')).toBe(row)
      expect(mocks.getSchoolYearById).toHaveBeenCalledWith(db, 'sy-1', userId)
    })
  })

  describe('listRegisteredSubjects', () => {
    it('returns subjects registered for the school year', () => {
      givenYear()
      const rows = [
        listedSubject(),
        listedSubject({
          id: 'reg-2',
          subjectId: 'sub-2',
          subjectName: 'Science',
          gradeLevel: 'Grade 8',
        }),
      ]
      mocks.listSchoolYearSubjects.mockReturnValue(rows)

      expect(listRegisteredSubjects(db, userId, 'sy-1')).toBe(rows)
      expect(mocks.listSchoolYearSubjects).toHaveBeenCalledWith(db, userId, 'sy-1')
    })
  })

  describe('registerSubjectForSchoolYear', () => {
    it('rejects a missing gradeLevel', () => {
      givenYear()

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            subjectId: 'sub-1',
          }),
        400,
        'gradeLevel is required',
      )
    })

    it('rejects a non-string gradeLevel', () => {
      givenYear()

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            subjectId: 'sub-1',
            gradeLevel: 7,
          }),
        400,
        'gradeLevel is required',
      )
    })

    it('rejects a blank gradeLevel', () => {
      givenYear()

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            subjectId: 'sub-1',
            gradeLevel: '   ',
          }),
        400,
        'gradeLevel is required',
      )
    })

    it('rejects an existing subjectId that is missing', () => {
      givenYear()
      mocks.subjectExists.mockReturnValue(false)

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            subjectId: 'missing-subject',
            gradeLevel: 'Grade 7',
          }),
        404,
        'subject not found',
      )
      expect(mocks.subjectExists).toHaveBeenCalledWith(db, 'missing-subject', userId)
      expect(mocks.schoolYearSubjectExists).not.toHaveBeenCalled()
      expect(mocks.resolveSubjectIdForRegistration).not.toHaveBeenCalled()
    })

    it('rejects a duplicate registration', () => {
      givenYear()
      mocks.subjectExists.mockReturnValue(true)
      mocks.schoolYearSubjectExists.mockReturnValue(true)

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            subjectId: '  sub-1  ',
            gradeLevel: '  Grade 7  ',
          }),
        409,
        'this subject and grade level are already registered for this school year',
      )
      expect(mocks.subjectExists).toHaveBeenCalledWith(db, 'sub-1', userId)
      expect(mocks.schoolYearSubjectExists).toHaveBeenCalledWith(
        db,
        'sy-1',
        'sub-1',
        'Grade 7',
      )
      expect(mocks.insertSchoolYearSubject).not.toHaveBeenCalled()
    })

    it('rejects when the new registration is missing from the list', () => {
      givenYear()
      mocks.subjectExists.mockReturnValue(true)
      mocks.schoolYearSubjectExists.mockReturnValue(false)
      mocks.listSchoolYearSubjects.mockReturnValue([
        listedSubject({ id: 'other-reg', subjectName: 'History' }),
      ])

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            subjectId: 'sub-1',
            gradeLevel: 'Grade 7',
          }),
        500,
        'failed to load school year subject',
      )
      expect(mocks.insertSchoolYearSubject).toHaveBeenCalled()
      expect(mocks.insertActivityLog).not.toHaveBeenCalled()
    })

    it('registers an existing subject and records activity', () => {
      givenYear()
      mocks.subjectExists.mockReturnValue(true)
      mocks.schoolYearSubjectExists.mockReturnValue(false)
      mockListIncludingInsert('Science')

      const result = registerSubjectForSchoolYear(db, userId, 'sy-1', {
        subjectId: 'sub-1',
        gradeLevel: 'Grade 8',
      })
      const inserted = insertedRegistration()

      expect(result).toMatchObject({
        id: inserted.id,
        subjectId: 'sub-1',
        gradeLevel: 'Grade 8',
        subjectName: 'Science',
      })
      expect(mocks.resolveSubjectIdForRegistration).not.toHaveBeenCalled()
      expect(mocks.insertSchoolYearSubject).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          schoolYearId: 'sy-1',
          subjectId: 'sub-1',
          gradeLevel: 'Grade 8',
        }),
      )
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SUBJECT_REGISTERED,
          summary: 'Registered Science for Grade 8',
          metadata: { schoolYearId: 'sy-1' },
        }),
      )
    })

    it('resolves a subject id when subjectId is omitted and records activity', () => {
      givenYear()
      mocks.resolveSubjectIdForRegistration.mockReturnValue('resolved-subject-id')
      mocks.schoolYearSubjectExists.mockReturnValue(false)
      mockListIncludingInsert('Mathematics')

      const result = registerSubjectForSchoolYear(db, userId, 'sy-1', {
        name: 'Mathematics',
        shortCode: '  MATH  ',
        gradeLevel: '  Grade 7  ',
      })

      expect(mocks.resolveSubjectIdForRegistration).toHaveBeenCalledWith(db, userId, {
        name: 'Mathematics',
        shortCode: 'MATH',
      })
      expect(mocks.subjectExists).not.toHaveBeenCalled()
      expect(result).toMatchObject({
        subjectId: 'resolved-subject-id',
        gradeLevel: 'Grade 7',
        subjectName: 'Mathematics',
      })
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SUBJECT_REGISTERED,
          summary: 'Registered Mathematics for Grade 7',
          metadata: { schoolYearId: 'sy-1' },
        }),
      )
    })

    it('passes an empty name when name is not a string', () => {
      givenYear()
      mocks.resolveSubjectIdForRegistration.mockImplementation(() => {
        throw new HttpError(400, 'name is required')
      })

      expectHttpError(
        () =>
          registerSubjectForSchoolYear(db, userId, 'sy-1', {
            gradeLevel: 'Grade 7',
            name: 5,
          }),
        400,
        'name is required',
      )
      expect(mocks.resolveSubjectIdForRegistration).toHaveBeenCalledWith(db, userId, {
        name: '',
        shortCode: undefined,
      })
    })
  })

  describe('unregisterSubjectFromSchoolYear', () => {
    it('rejects a blank registration id', () => {
      givenYear()

      expectHttpError(
        () => unregisterSubjectFromSchoolYear(db, userId, 'sy-1', '   '),
        400,
        'registrationId is required',
      )
      expectHttpError(
        () => unregisterSubjectFromSchoolYear(db, userId, 'sy-1', ''),
        400,
        'registrationId is required',
      )
      expect(mocks.getSchoolYearSubjectById).not.toHaveBeenCalled()
    })

    it('rejects a missing registration', () => {
      givenYear()
      mocks.getSchoolYearSubjectById.mockReturnValue(undefined)

      expectHttpError(
        () => unregisterSubjectFromSchoolYear(db, userId, 'sy-1', 'reg-missing'),
        404,
        'subject registration not found for this school year',
      )
      expect(mocks.listSchoolYearSubjects).not.toHaveBeenCalled()
    })

    it('rejects when the registration is missing from the list', () => {
      givenYear()
      mocks.getSchoolYearSubjectById.mockReturnValue({
        id: 'reg-1',
        subjectId: 'sub-1',
      })
      mocks.listSchoolYearSubjects.mockReturnValue([
        listedSubject({ id: 'other-reg', subjectName: 'History' }),
      ])

      expectHttpError(
        () => unregisterSubjectFromSchoolYear(db, userId, 'sy-1', 'reg-1'),
        404,
        'subject registration not found for this school year',
      )
      expect(mocks.subjectUsedInClassOrScores).not.toHaveBeenCalled()
    })

    it('rejects when the subject is in use', () => {
      givenYear()
      mocks.getSchoolYearSubjectById.mockReturnValue({
        id: 'reg-1',
        subjectId: 'sub-1',
      })
      mocks.listSchoolYearSubjects.mockReturnValue([listedSubject()])
      mocks.subjectUsedInClassOrScores.mockReturnValue(true)

      expectHttpError(
        () => unregisterSubjectFromSchoolYear(db, userId, 'sy-1', 'reg-1'),
        409,
        'cannot unregister: subject is assigned to a class or used in score events',
      )
      expect(mocks.subjectUsedInClassOrScores).toHaveBeenCalledWith(db, userId, 'sub-1')
      expect(mocks.deleteSchoolYearSubjectById).not.toHaveBeenCalled()
    })

    it('rejects when the delete changes no rows', () => {
      givenYear()
      mocks.getSchoolYearSubjectById.mockReturnValue({
        id: 'reg-1',
        subjectId: 'sub-1',
      })
      mocks.listSchoolYearSubjects.mockReturnValue([listedSubject()])
      mocks.subjectUsedInClassOrScores.mockReturnValue(false)
      mocks.deleteSchoolYearSubjectById.mockReturnValue({ changes: 0 })

      expectHttpError(
        () => unregisterSubjectFromSchoolYear(db, userId, 'sy-1', 'reg-1'),
        404,
        'subject registration not found for this school year',
      )
      expect(mocks.insertActivityLog).not.toHaveBeenCalled()
    })

    it('removes the registration and records activity', () => {
      givenYear()
      mocks.getSchoolYearSubjectById.mockReturnValue({
        id: 'reg-1',
        subjectId: 'sub-1',
      })
      mocks.listSchoolYearSubjects.mockReturnValue([
        listedSubject({
          id: 'other-reg',
          subjectId: 'other-subject',
          subjectName: 'History',
          gradeLevel: 'Grade 9',
        }),
        listedSubject({
          id: 'reg-1',
          subjectName: 'Mathematics',
          gradeLevel: 'Grade 7',
        }),
      ])
      mocks.subjectUsedInClassOrScores.mockReturnValue(false)
      mocks.deleteSchoolYearSubjectById.mockReturnValue({ changes: 1 })

      expect(
        unregisterSubjectFromSchoolYear(db, userId, 'sy-1', '  reg-1  '),
      ).toBeUndefined()
      expect(mocks.getSchoolYearSubjectById).toHaveBeenCalledWith(
        db,
        'sy-1',
        'reg-1',
      )
      expect(mocks.deleteSchoolYearSubjectById).toHaveBeenCalledWith(
        db,
        'sy-1',
        'reg-1',
      )
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SUBJECT_UNREGISTERED,
          summary: 'Removed Mathematics (Grade 7) from school year',
          metadata: { schoolYearId: 'sy-1' },
        }),
      )
    })
  })

  describe('assertSubjectRegisteredForActiveYear', () => {
    it('rejects when there is no active school year', () => {
      mocks.getActiveSchoolYear.mockReturnValue(undefined)

      expectHttpError(
        () => assertSubjectRegisteredForActiveYear(db, userId, 'sub-1'),
        400,
        'no active school year; create one and register subjects first',
      )
      expect(mocks.isSubjectRegisteredForActiveYear).not.toHaveBeenCalled()
    })

    it('rejects a subject that is not registered for the active year', () => {
      mocks.getActiveSchoolYear.mockReturnValue(schoolYear({ isActive: true }))
      mocks.isSubjectRegisteredForActiveYear.mockReturnValue(false)

      expectHttpError(
        () => assertSubjectRegisteredForActiveYear(db, userId, 'sub-1'),
        400,
        'subject must be registered for the active school year before assigning to a class',
      )
    })

    it('accepts a subject registered for the active year', () => {
      mocks.getActiveSchoolYear.mockReturnValue(schoolYear({ isActive: true }))
      mocks.isSubjectRegisteredForActiveYear.mockReturnValue(true)

      expect(assertSubjectRegisteredForActiveYear(db, userId, 'sub-1')).toBeUndefined()
      expect(mocks.isSubjectRegisteredForActiveYear).toHaveBeenCalledWith(
        db,
        userId,
        'sub-1',
      )
    })
  })
})
